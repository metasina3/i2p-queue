package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
)

func fmtType(err error) string { return fmt.Sprintf("%T", err) }

func main() {
	// Secure newly created database and backup files, including WAL sidecars.
	syscall.Umask(0077)
	if err := run(os.Args[1:]); err != nil {
		slog.Error(err.Error())
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) > 0 && args[0] == "inspect-db" && len(args) <= 2 {
		path := envDefault("DB_PATH", "data/queue.db")
		if len(args) == 2 {
			path = args[1]
		}
		return printDatabaseDiagnostics(context.Background(), path, os.Stdout)
	}
	if len(args) == 3 && args[0] == "snapshot-db" {
		return snapshotDatabase(context.Background(), args[1], args[2], os.Stdout)
	}
	c, err := runtimeConfig()
	if err != nil {
		return err
	}
	if len(args) == 1 && args[0] == "healthcheck" {
		client := &http.Client{Timeout: 3 * time.Second}
		req, err := http.NewRequest("GET", "http://127.0.0.1:"+c.port+c.prefix+"/healthz", nil)
		if err != nil {
			return err
		}
		res, err := client.Do(req)
		if err != nil {
			return err
		}
		defer res.Body.Close()
		if res.StatusCode != http.StatusNoContent {
			return errors.New("health check failed")
		}
		return nil
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	initializing := len(args) == 1 && args[0] == "init-db"
	if os.Getenv("REQUIRE_EXISTING_DB") == "true" && !initializing {
		info, err := os.Stat(c.dbPath)
		if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
			return errors.New("queue database is missing; initialize a fresh install or migrate the existing volume first")
		}
	}
	if initializing {
		if _, err := os.Lstat(c.dbPath); !errors.Is(err, os.ErrNotExist) {
			return errors.New("initialization requires an empty destination directory")
		}
	}
	s, err := openStore(ctx, c)
	if err != nil {
		return fmt.Errorf("open database: %w", err)
	}
	defer s.db.Close()
	if initializing {
		return nil
	}
	if len(args) == 1 && args[0] == "rotate-admin" {
		return s.rotateAdmin(ctx, os.Getenv("ADMIN_USERNAME"), os.Getenv("ADMIN_PASSWORD"))
	}
	if len(args) == 1 && args[0] == "revoke-access" {
		tx, err := s.db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		if _, err := tx.ExecContext(ctx, "DELETE FROM faculty_invites; DELETE FROM sessions"); err != nil {
			return err
		}
		return tx.Commit()
	}
	if len(args) == 1 && args[0] == "revoke-sessions" {
		_, err := s.db.ExecContext(ctx, "DELETE FROM sessions")
		return err
	}
	if len(args) == 2 && args[0] == "backup" {
		dest, err := filepath.Abs(args[1])
		if err != nil {
			return err
		}
		if _, err := os.Lstat(dest); !errors.Is(err, os.ErrNotExist) {
			return errors.New("backup destination must be a new file")
		}
		if _, err := s.db.ExecContext(ctx, "VACUUM INTO ?", dest); err != nil {
			return err
		}
		if err := syncPath(dest); err != nil {
			return err
		}
		return syncPath(filepath.Dir(dest))
	}
	if len(args) != 0 {
		return errors.New("usage: i2p-queue [healthcheck | rotate-admin | revoke-sessions | revoke-access | backup DESTINATION]")
	}
	a, err := newServer(c, s)
	if err != nil {
		return err
	}
	go a.announceMidnight(ctx)
	httpServer := &http.Server{
		Addr: net.JoinHostPort("0.0.0.0", c.port), Handler: a,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 12 * time.Second,
		WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16 * 1024,
	}
	shutdownDone := make(chan struct{})
	go func() {
		defer close(shutdownDone)
		<-ctx.Done()
		a.hub.close()
		shutdown, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		if err := httpServer.Shutdown(shutdown); err != nil {
			_ = httpServer.Close()
		}
	}()
	slog.Info("queue listening", "port", c.port, "prefix", c.prefix+"/")
	err = httpServer.ListenAndServe()
	if errors.Is(err, http.ErrServerClosed) {
		<-shutdownDone
		return nil
	}
	return err
}

func syncPath(path string) error {
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()
	return file.Sync()
}
