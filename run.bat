@echo off
set PYTHONPATH=.
title CTU Academic Format Inspector
echo ========================================================
echo Dang khoi dong CTU Academic Format Inspector...
echo Giao dien Web: http://localhost:8000
echo Tai lieu API:  http://localhost:8000/docs
echo ========================================================
python -m uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
pause
