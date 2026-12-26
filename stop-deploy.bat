@echo off
title HanyuAI - Stop Deploy
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\stop-deploy.ps1"
