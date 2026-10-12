package main

import (
	"log"
	"os"
	"os/signal"
	"syscall"

	"devnest/internal/cache"
	"devnest/internal/config"
	"devnest/internal/db"
	"devnest/internal/worker"
)

func main() {
	cfg := config.Load()
	db.Connect(cfg.DatabaseURL)
	cache.Init(cfg.RedisURL)

	log.Println("DevPulse standalone worker process started")
	worker.StartPool(4)

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh
	log.Println("DevPulse worker shutting down gracefully")
}

