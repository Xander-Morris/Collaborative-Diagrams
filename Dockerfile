# The whole app in one image: the server also serves the built frontend. See docs/Deploying.md.
FROM node:24-alpine AS frontend
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM eclipse-temurin:25-jdk AS backend
WORKDIR /app
COPY backend/.mvn .mvn
COPY backend/mvnw backend/pom.xml ./
# On its own, so that changing the code doesn't download everything again.
RUN ./mvnw -B -q dependency:go-offline
COPY backend/src/main src/main
COPY --from=frontend /app/dist src/main/resources/static
RUN ./mvnw -B -q package -Dmaven.test.skip=true

FROM eclipse-temurin:25-jre
# Exports need these to draw characters that the bundled fonts lack.
RUN apt-get update && apt-get install -y --no-install-recommends fontconfig fonts-noto-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=backend /app/target/backend-0.0.1-SNAPSHOT.jar app.jar
RUN useradd --system app
USER app
# For a small server: half of its memory for the heap, and quicker starts in exchange for less optimised code.
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=50 -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xss512k"
EXPOSE 8080
CMD ["java", "-jar", "app.jar"]
