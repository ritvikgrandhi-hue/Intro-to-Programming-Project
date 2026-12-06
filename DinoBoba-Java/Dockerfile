FROM eclipse-temurin:17-jdk-jammy AS build
WORKDIR /app
COPY lib lib
COPY src src
RUN mkdir build && javac -encoding UTF-8 -cp 'lib/*' -d build src/*.java

FROM eclipse-temurin:17-jre-jammy
RUN apt-get update && apt-get install -y --no-install-recommends sqlite3 && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 dino && mkdir /data && chown dino /data
WORKDIR /app
COPY --from=build /app/build build
COPY lib lib
COPY config config
COPY public public
USER dino
ENV DINO_DATA_DIR=/data
EXPOSE 8000
CMD ["java", "-cp", "build:lib/*", "App"]
