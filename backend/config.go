package main

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
)

type config struct {
	origin, prefix, port, dbPath, webDir, brandingDir string
	secure                                            bool
	staffKey, encryptionKey                           []byte
	proxies                                           []netip.Prefix
}

func envDefault(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

var (
	basePattern = regexp.MustCompile(`^(/[A-Za-z0-9._~-]+)+$`)
	dnsLabel    = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
)

func validHostname(host string) bool {
	if net.ParseIP(host) != nil {
		return true
	}
	if len(host) > 253 {
		return false
	}
	for label := range strings.SplitSeq(host, ".") {
		if !dnsLabel.MatchString(label) {
			return false
		}
	}
	return true
}

func runtimeConfig() (config, error) {
	c := config{
		origin: os.Getenv("PUBLIC_ORIGIN"), port: envDefault("APP_PORT", "8080"),
		dbPath: envDefault("DB_PATH", "data/queue.db"), webDir: envDefault("WEB_DIR", "frontend/dist"),
		brandingDir: envDefault("BRANDING_DIR", "assets/branding"),
	}
	base := envDefault("BASE_PATH", "/queue")
	if base != "/" {
		c.prefix = strings.TrimSuffix(base, "/")
		if !basePattern.MatchString(c.prefix) {
			return c, errors.New("BASE_PATH must be / or a valid path prefix")
		}
		for segment := range strings.SplitSeq(c.prefix[1:], "/") {
			if segment == "." || segment == ".." {
				return c, errors.New("BASE_PATH cannot contain dot segments")
			}
		}
	}
	port, err := strconv.Atoi(c.port)
	if err != nil || port < 1024 || port > 65535 || strconv.Itoa(port) != c.port {
		return c, errors.New("APP_PORT must be an unprivileged port")
	}
	u, err := url.Parse(c.origin)
	if err != nil || !validHostname(u.Hostname()) || u.User != nil || u.Path != "" || u.ForceQuery ||
		u.RawQuery != "" || u.Fragment != "" || strings.Contains(c.origin, "#") ||
		u.Host != strings.ToLower(u.Host) || strings.HasSuffix(u.Host, ":") {
		return c, errors.New("PUBLIC_ORIGIN must be a canonical origin with no path")
	}
	if u.Port() != "" {
		n, err := strconv.Atoi(u.Port())
		if err != nil || n < 1 || n > 65535 || strconv.Itoa(n) != u.Port() ||
			(u.Scheme == "https" && n == 443) || (u.Scheme == "http" && n == 80) {
			return c, errors.New("PUBLIC_ORIGIN must use canonical port syntax")
		}
	}
	c.secure = u.Scheme == "https"
	if !c.secure {
		ip := net.ParseIP(u.Hostname())
		if u.Scheme != "http" || os.Getenv("ALLOW_INSECURE_HTTP") != "true" ||
			(u.Hostname() != "localhost" && !ip.IsLoopback()) {
			return c, errors.New("PUBLIC_ORIGIN must use HTTPS except in explicit local testing")
		}
	}
	for item := range strings.SplitSeq(os.Getenv("TRUST_PROXY_CIDRS"), ",") {
		if item = strings.TrimSpace(item); item == "" {
			continue
		}
		prefix, err := netip.ParsePrefix(item)
		if err != nil || prefix.Bits() == 0 {
			return c, fmt.Errorf("invalid TRUST_PROXY_CIDRS entry")
		}
		c.proxies = append(c.proxies, prefix.Masked())
	}
	c.staffKey, err = base64.StdEncoding.Strict().DecodeString(os.Getenv("STAFF_LOOKUP_KEY"))
	if err != nil || len(c.staffKey) != 32 {
		return c, errors.New("STAFF_LOOKUP_KEY must encode 32 random bytes in standard base64")
	}
	c.encryptionKey, err = base64.StdEncoding.Strict().DecodeString(os.Getenv("FACULTY_PASSWORD_ENCRYPTION_KEY"))
	if err != nil || len(c.encryptionKey) != 32 || bytes.Equal(c.staffKey, c.encryptionKey) {
		return c, errors.New("FACULTY_PASSWORD_ENCRYPTION_KEY must encode 32 random bytes distinct from STAFF_LOOKUP_KEY")
	}
	return c, nil
}
