FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS web-deps
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci

FROM web-deps AS frontend
COPY web/ ./
COPY internal/geo/cities.json /src/internal/geo/cities.json
RUN npm run build

FROM web-deps AS browser-test
RUN npx playwright install --with-deps --only-shell chromium
COPY web/ ./
COPY internal/geo/cities.json /src/internal/geo/cities.json

FROM --platform=$BUILDPLATFORM golang:1.26 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/ ./cmd/
COPY internal/ ./internal/
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /out/goulash ./cmd/goulash

FROM build AS go-test
COPY Makefile ./

FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /out/goulash /goulash
COPY --from=frontend /src/web/dist /web/dist
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/goulash"]
CMD ["serve"]
