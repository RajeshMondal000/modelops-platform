
@echo off

title Stop ModelOps Development Environment

cd /d "%~dp0"

echo.
echo Stopping ModelOps Docker services...
echo.

docker compose ^
    -f docker-compose.yml ^
    -f docker-compose.dev.yml ^
    stop

echo.
echo Docker services have been stopped.
echo.
echo Close the separate ModelOps Frontend - Vite window
echo if you also want to stop the frontend development server.
echo.

pause
