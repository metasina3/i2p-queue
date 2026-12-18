package main

import (
	"embed"
	"encoding/json"
	"net/http"
)

//go:embed pwa/*.png
var appIcons embed.FS

const staffWorker = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
`

func (a *server) manifest(w http.ResponseWriter) {
	type icon struct {
		Src     string `json:"src"`
		Sizes   string `json:"sizes"`
		Type    string `json:"type"`
		Purpose string `json:"purpose"`
	}
	w.Header().Set("Content-Type", "application/manifest+json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"name": "پنل منشی جشنواره ایده تا محصول", "short_name": "نوبت ارائه", "lang": "fa", "dir": "rtl",
		"id": a.prefix + "/staff", "start_url": a.prefix + "/staff", "scope": a.prefix + "/staff",
		"display": "standalone", "background_color": "#f5f6f7", "theme_color": "#f5f6f7",
		"icons": []icon{
			{a.prefix + "/pwa/icon-192.png", "192x192", "image/png", "any"},
			{a.prefix + "/pwa/icon-512.png", "512x512", "image/png", "any maskable"},
		},
	})
}
