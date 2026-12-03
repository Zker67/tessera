# Tessera 单镜像：Go 服务端同时提供 REST API、/mcp 端点和提醒调度（不再托管前端）。
# 构建上下文为仓库根目录：docker build -f deploy/Dockerfile .

ARG GO_IMAGE=golang:1.27-bookworm

# ---------- 构建 ----------
FROM ${GO_IMAGE} AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd cmd
COPY internal internal
# 纯 Go 构建（modernc.org/sqlite 不需要 cgo）；timetzdata 把时区数据库编进二进制，运行镜像里没有 zoneinfo
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -tags timetzdata -ldflags "-s -w" \
      -o /out/tessera-server ./cmd/tessera-server \
  && mkdir -p /out/data

# ---------- 运行镜像：只有二进制和 CA 证书 ----------
FROM scratch
# ntfy 走 HTTPS 时需要 CA 证书
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /out/tessera-server /tessera-server
# 数据目录属于 uid 1000，与 Node 版镜像的 node 用户相同，原有数据卷可以直接沿用
COPY --from=build --chown=1000:1000 /out/data /data
ENV HOST=0.0.0.0 \
    PORT=3000 \
    TESSERA_DATA_DIR=/data
USER 1000:1000
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["/tessera-server", "healthcheck"]
ENTRYPOINT ["/tessera-server"]
CMD ["serve"]
