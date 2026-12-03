package com.cscec.wuye.controller;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;

import static com.cscec.wuye.controller.HttpSupport.contentType;
import static com.cscec.wuye.controller.HttpSupport.send;

/** Serves the frontend from the configured web directory. */
public final class StaticResourceHandler implements HttpHandler {
    private final Path webRoot;

    public StaticResourceHandler(Path webRoot) throws IOException {
        this.webRoot = webRoot.toRealPath();
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        try {
            String method = exchange.getRequestMethod();
            boolean head = "HEAD".equals(method);
            if (!head && !"GET".equals(method)) {
                exchange.getResponseHeaders().set("Allow", "GET, HEAD");
                send(exchange, 405, "Method Not Allowed", "text/plain");
                return;
            }

            Path file = resolve(exchange.getRequestURI().getPath());
            if (file == null) {
                exchange.sendResponseHeaders(404, -1);
                return;
            }
            long length = Files.size(file);
            exchange.getResponseHeaders().set("Content-Type", contentType(file.toString()));
            exchange.getResponseHeaders().set("Cache-Control", "no-cache");
            if (head || length == 0) {
                exchange.getResponseHeaders().set("Content-Length", Long.toString(length));
                exchange.sendResponseHeaders(200, -1);
                return;
            }
            exchange.sendResponseHeaders(200, length);
            Files.copy(file, exchange.getResponseBody());
        } catch (InvalidPathException e) {
            send(exchange, 400, "Bad Request", "text/plain");
        } finally {
            exchange.close();
        }
    }

    private Path resolve(String requestPath) throws IOException {
        String relativePath = requestPath.startsWith("/") ? requestPath.substring(1) : requestPath;
        Path requestedFile = webRoot.resolve(relativePath).normalize();
        Path file = existingFile(requestedFile);
        return file == null ? existingFile(webRoot.resolve("index.html")) : file;
    }

    private Path existingFile(Path file) throws IOException {
        if (!file.startsWith(webRoot) || !Files.isRegularFile(file)) {
            return null;
        }
        Path realPath = file.toRealPath();
        return realPath.startsWith(webRoot) ? realPath : null;
    }
}
