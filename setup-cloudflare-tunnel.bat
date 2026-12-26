@echo off
title HanyuAI - Setup Cloudflare Tunnel
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\setup-cloudflare-tunnel.ps1"
