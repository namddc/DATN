@echo off
title HanyuAI - Start Production + Cloudflare Tunnel
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\start-deploy.ps1" %*
