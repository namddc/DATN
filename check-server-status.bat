@echo off
title HanyuAI - Kiem tra trang thai Server
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\status-deploy.ps1"
