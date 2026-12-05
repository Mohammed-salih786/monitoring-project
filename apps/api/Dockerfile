FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /srv/api
COPY apps/api/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY apps/api/app ./app
COPY apps/api/bootstrap_admin.py ./bootstrap_admin.py
EXPOSE 4000
CMD ["sh", "-c", "gunicorn --bind 0.0.0.0:${API_PORT:-4000} --workers 2 --threads 4 --access-logfile - --error-logfile - 'app:create_app()'"]
