package com.shorthunter.app;

import android.net.Network;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;

final class MarketHttp {
    private MarketHttp() {}

    static String get(String target, Network network) throws Exception {
        URL url = new URL(target);
        String host = url.getHost();
        if (!"https".equalsIgnoreCase(url.getProtocol()) || url.getUserInfo() != null
                || (url.getPort() != -1 && url.getPort() != 443) || !allowedHost(host)) {
            throw new SecurityException("仅允许东方财富和腾讯免费行情地址");
        }
        HttpURLConnection conn = (HttpURLConnection) (network == null
                ? url.openConnection() : network.openConnection(url));
        try {
            conn.setConnectTimeout(6500);
            conn.setReadTimeout(8000);
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36");
            conn.setRequestProperty("Accept", "application/json,text/plain,*/*");
            conn.setRequestProperty("Referer", host.endsWith(".gtimg.cn") ? "https://gu.qq.com/" : "https://quote.eastmoney.com/");
            int code = conn.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) throw new java.io.IOException("HTTP " + code);
            Charset charset = "qt.gtimg.cn".equals(host) ? Charset.forName("GB18030") : StandardCharsets.UTF_8;
            StringBuilder result = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream(), charset))) {
                char[] block = new char[4096];
                int count;
                while ((count = reader.read(block)) != -1) {
                    if (result.length() + count > 2_000_000) throw new java.io.IOException("行情响应过大");
                    result.append(block, 0, count);
                }
            }
            if (result.length() == 0) throw new java.io.IOException("行情响应为空");
            return result.toString();
        } finally {
            conn.disconnect();
        }
    }

    private static boolean allowedHost(String host) {
        switch (host) {
            case "push2.eastmoney.com":
            case "push2his.eastmoney.com":
            case "searchapi.eastmoney.com":
            case "datacenter-web.eastmoney.com":
            case "np-anotice-stock.eastmoney.com":
            case "qt.gtimg.cn":
            case "web.ifzq.gtimg.cn":
                return true;
            default:
                return false;
        }
    }
}
