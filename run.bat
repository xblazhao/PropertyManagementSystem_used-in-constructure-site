@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist target\wuye-management.jar (
  echo 未找到可执行 JAR，请先运行 start.bat 或执行 mvnw.cmd package。
  pause
  exit /b 1
)
java -jar target\wuye-management.jar 8080
pause
