@echo off
title HanyuAI - Cau hinh May nay lam Server 24/7
net session >nul 2>&1
if %errorLevel% == 0 (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\setup-windows-server.ps1"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','%~dp0deploy\setup-windows-server.ps1'"
)
