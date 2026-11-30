
@echo off
setlocal

title ModelOps Development Environment

cd /d "%~dp0"

echo.
echo ==========================================
echo       MODEL OPS DEVELOPMENT STARTUP
echo ==========================================
echo.


REM ------------------------------------------
REM Check environment configuration
REM ------------------------------------------

if not exist ".env" (
    echo ERROR: Root .env file not found.
    echo.
    echo Copy .env.example to .env and configure it.
    pause
    exit /b 1
)


REM ------------------------------------------
REM Check Docker Desktop
REM ------------------------------------------

echo Checking Docker...

docker info >nul 2>&1

if errorlevel 1 (
    echo ERROR: Docker Desktop is not running.
    echo Start Docker Desktop and try again.
    pause
    exit /b 1
)

echo Docker is available.


REM ------------------------------------------
REM Check frontend dependencies
REM ------------------------------------------

if not exist "frontend\node_modules" (

    echo.
    echo Installing frontend dependencies...

    pushd frontend

    call npm ci

    if errorlevel 1 (
        popd
        echo Frontend dependency installation failed.
        pause
        exit /b 1
    )

    popd
)


REM ------------------------------------------
REM Validate Compose configuration
REM ------------------------------------------

echo.
echo Validating development Compose configuration...

docker compose ^
    -f docker-compose.yml ^
    -f docker-compose.dev.yml ^
    config --quiet

if errorlevel 1 (
    echo ERROR: Invalid Docker Compose configuration.
    pause
    exit /b 1
)


REM ------------------------------------------
REM Start local frontend
REM ------------------------------------------

echo.
echo Starting React frontend...

start "ModelOps Frontend - Vite" cmd /k "cd /d ""%~dp0frontend"" && npm run dev"


REM ------------------------------------------
REM Start Docker with file watching
REM ------------------------------------------

echo.
echo Starting ModelOps infrastructure and watchers...
echo.
echo Backend code changes will synchronize automatically.
echo Dependency changes will rebuild the images.
echo.
echo Press CTRL+C here to stop the Docker development stack.
echo.

docker compose ^
    -f docker-compose.yml ^
    -f docker-compose.dev.yml ^
    up --watch


endlocal
