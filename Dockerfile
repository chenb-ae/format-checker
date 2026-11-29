# Base lightweight Python runtime
FROM python:3.11-slim

# Prevent Python from writing bytecode and enable unbuffered logging
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080

# Working directory inside container
WORKDIR /app

# Upgrade pip and install Python dependencies
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r /app/backend/requirements.txt

# Copy backend application code
COPY backend/ /app/backend/

# Expose default Cloud Run port
EXPOSE 8080

# Run uvicorn server binding to the Cloud Run PORT environment variable
CMD exec uvicorn backend.main:app --host 0.0.0.0 --port ${PORT} --workers 1
