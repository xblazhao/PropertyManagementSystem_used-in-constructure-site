@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist config\application.properties (
  echo 请先复制 config\application.properties.example 为 config\application.properties 并填写 MySQL 密码。
  pause
  exit /b 1
)
call mvnw.cmd -DskipTests package
if errorlevel 1 (
  echo Maven 构建失败，请检查 Java 17+、网络和上方错误信息。
  pause
  exit /b 1
)
start "" http://localhost:8080
java -jar target\wuye-management.jar 8080
pause
