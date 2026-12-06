// ==UserScript==
// @name         咪咕 × B站全屏滚动弹幕 (Migu Bili Danmaku)
// @namespace    https://github.com/YiHx/migu-bili-danmaku
// @version      1.0.9
// @description  在咪咕视频网页版全屏从右到左滚动显示 B 站任意直播间实时弹幕 + 咪咕聊天室实时弹幕，支持防剧透延迟与全浏览器（Safari/Chrome/Edge/Firefox/移动端）全屏接管
// @author       xuanh08
// @license      MIT
// @homepageURL  https://github.com/YiHx/migu-bili-danmaku
// @supportURL   https://github.com/YiHx/migu-bili-danmaku/issues
// @icon         https://www.miguvideo.com/favicon.ico
// @match        https://www.miguvideo.com/*
// @match        https://m.miguvideo.com/*
// @grant        GM_xmlhttpRequest
// @grant        GM.xmlHttpRequest
// @connect      api.bilibili.com
// @connect      api.live.bilibili.com
// @tag          咪咕视频
// @tag          B站弹幕
// @tag          弹幕
// @tag          全屏
// @tag          体育直播
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  if (window.__MBD_LOADED__) return;
  window.__MBD_LOADED__ = true;

  /* =========================================================================
   * 1. Config & Persistence
   * ========================================================================= */
  const STORAGE_KEY = 'mbd_config_v1';

  const DEFAULT_CONFIG = {
    enabled: true,
    biliEnabled: true,
    biliRoomInput: '',
    biliDelaySec: 0,
    miguEnabled: true,
    miguChatSelector: '',
    miguFilterNoise: true,
    fontSize: 24,
    opacity: 0.9,
    durationSec: 9,
    areaRatio: 0.45,
    maxOnScreen: 45,
    keepColor: true,
    showSourceTag: false,
  };

  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_CONFIG };
      return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  function saveConfig(cfg) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch {
      // ignore quota / private mode errors
    }
  }

  const config = loadConfig();

  /* =========================================================================
   * 2. Cross-Manager Network Helper (Safari Userscripts / Stay / TM / VM)
   * ========================================================================= */
  function gmRequest(details) {
    const fn =
      typeof GM_xmlhttpRequest === 'function'
        ? GM_xmlhttpRequest
        : typeof GM !== 'undefined' && typeof GM.xmlHttpRequest === 'function'
          ? GM.xmlHttpRequest.bind(GM)
          : null;

    if (!fn) {
      return Promise.reject(
        new Error('未检测到 GM_xmlhttpRequest，请确认在油猴/Userscripts 扩展中运行')
      );
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (ok, val) => {
        if (settled) return;
        settled = true;
        if (ok) resolve(val);
        else reject(val);
      };
      try {
        const ret = fn({
          method: 'GET',
          timeout: 10000,
          ...details,
          onload: (res) => done(true, res),
          onerror: (err) => done(false, err instanceof Error ? err : new Error('跨域请求失败')),
          ontimeout: () => done(false, new Error('请求超时')),
        });
        if (ret && typeof ret.then === 'function') {
          ret.then(
            (res) => done(true, res),
            (err) => done(false, err instanceof Error ? err : new Error(String(err)))
          );
        }
      } catch (err) {
        done(false, err);
      }
    });
  }

  async function gmGetJson(url) {
    const res = await gmRequest({
      url,
      responseType: 'text',
      headers: { Accept: 'application/json' },
    });
    const text = res?.responseText ?? (typeof res?.response === 'string' ? res.response : '');
    if (!text) throw new Error(`空响应 (${res?.status || 'unknown'})`);
    return JSON.parse(text);
  }

  /* =========================================================================
   * 3. Pure-JS MD5 & Bilibili WBI Signing (Zero External Dependencies)
   * ========================================================================= */
  const MD5_S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const MD5_K = Array.from({ length: 64 }, (_, i) =>
    Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0
  );

  function md5Hex(input) {
    const msg = new TextEncoder().encode(input);
    const bitLen = msg.length * 8;
    const padLen = ((56 - ((msg.length + 1) % 64)) + 64) % 64;
    const buf = new Uint8Array(msg.length + 1 + padLen + 8);
    buf.set(msg);
    buf[msg.length] = 0x80;

    const view = new DataView(buf.buffer);
    view.setUint32(buf.length - 8, bitLen >>> 0, true);
    view.setUint32(buf.length - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

    let a0 = 0x67452301;
    let b0 = 0xefcdab89;
    let c0 = 0x98badcfe;
    let d0 = 0x10325476;

    for (let offset = 0; offset < buf.length; offset += 64) {
      const M = new Uint32Array(16);
      for (let j = 0; j < 16; j++) {
        M[j] = view.getUint32(offset + j * 4, true);
      }
      let A = a0;
      let B = b0;
      let C = c0;
      let D = d0;

      for (let i = 0; i < 64; i++) {
        let F;
        let g;
        if (i < 16) {
          F = (B & C) | (~B & D);
          g = i;
        } else if (i < 32) {
          F = (D & B) | (~D & C);
          g = (5 * i + 1) % 16;
        } else if (i < 48) {
          F = B ^ C ^ D;
          g = (3 * i + 5) % 16;
        } else {
          F = C ^ (B | ~D);
          g = (7 * i) % 16;
        }
        F = (F + A + MD5_K[i] + M[g]) >>> 0;
        A = D;
        D = C;
        C = B;
        const s = MD5_S[i];
        B = (B + (((F << s) | (F >>> (32 - s))) >>> 0)) >>> 0;
      }

      a0 = (a0 + A) >>> 0;
      b0 = (b0 + B) >>> 0;
      c0 = (c0 + C) >>> 0;
      d0 = (d0 + D) >>> 0;
    }

    const out = new Uint8Array(16);
    const ov = new DataView(out.buffer);
    ov.setUint32(0, a0, true);
    ov.setUint32(4, b0, true);
    ov.setUint32(8, c0, true);
    ov.setUint32(12, d0, true);
    return Array.from(out, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  const WBI_MIXIN_TAB = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
    27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
    37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
    22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
  ];

  function signWbiParams(params, imgKey, subKey) {
    const raw = imgKey + subKey;
    const mixinKey = WBI_MIXIN_TAB.map((i) => raw[i] || '').join('').slice(0, 32);
    const payload = { ...params, wts: Math.round(Date.now() / 1000) };
    const query = Object.keys(payload)
      .sort()
      .map((k) => {
        const v = String(payload[k]).replace(/[!'()*]/g, '');
        return `${encodeURIComponent(k)}=${encodeURIComponent(v)}`;
      })
      .join('&');
    const wRid = md5Hex(query + mixinKey);
    return `${query}&w_rid=${wRid}`;
  }

  function parseBiliRoomId(raw) {
    if (!raw) return null;
    const s = String(raw).trim();
    const m = s.match(/(?:live\.bilibili\.com\/(?:blanc\/|h5\/)?)?(\d{1,12})/);
    return m ? Number(m[1]) : null;
  }

  /* =========================================================================
   * 4. Bilibili Live WebSocket Client (Zero-Cookie WBI + Native Zlib Inflate)
   * ========================================================================= */
  function encodeBiliPacket(op, body) {
    const bodyStr = typeof body === 'string' ? body : JSON.stringify(body);
    const bodyBytes = new TextEncoder().encode(bodyStr);
    const buf = new ArrayBuffer(16 + bodyBytes.length);
    const dv = new DataView(buf);
    dv.setUint32(0, 16 + bodyBytes.length);
    dv.setUint16(4, 16);
    dv.setUint16(6, 1);
    dv.setUint32(8, op);
    dv.setUint32(12, 1);
    new Uint8Array(buf, 16).set(bodyBytes);
    return buf;
  }

  async function inflateZlib(bytes) {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const ab = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(ab);
  }

  async function decodeBiliPackets(u8, onJson) {
    const decoder = new TextDecoder();
    let offset = 0;
    while (offset + 16 <= u8.length) {
      const dv = new DataView(u8.buffer, u8.byteOffset + offset, u8.byteLength - offset);
      const pktLen = dv.getUint32(0);
      const hdrLen = dv.getUint16(4);
      const protover = dv.getUint16(6);
      const op = dv.getUint32(8);
      if (pktLen < 16 || hdrLen < 16 || offset + pktLen > u8.length) break;

      const body = u8.subarray(offset + hdrLen, offset + pktLen);
      if (op === 5) {
        if (protover === 0) {
          try {
            onJson(JSON.parse(decoder.decode(body)));
          } catch {
            // ignore malformed JSON
          }
        } else if (protover === 2 && typeof DecompressionStream !== 'undefined') {
          try {
            const inner = await inflateZlib(body);
            await decodeBiliPackets(inner, onJson);
          } catch {
            // ignore corrupt deflate block
          }
        }
      } else if (op === 8) {
        try {
          onJson({ cmd: '__AUTH_REPLY__', data: JSON.parse(decoder.decode(body)) });
        } catch {
          // ignore
        }
      }
      offset += pktLen;
    }
  }

  class BiliLiveClient {
    constructor({ onDanmaku, onStatus }) {
      this.onDanmaku = onDanmaku;
      this.onStatus = onStatus;
      this.ws = null;
      this.hbTimer = null;
      this.reconnectTimer = null;
      this.running = false;
      this.roomId = null;
      this.realRoomId = null;
      this.hostIndex = 0;
      this.retryCount = 0;
      this.msgCount = 0;
      this.sessionId = 0;
    }

    async connect(input) {
      const parsed = parseBiliRoomId(input);
      if (!parsed) {
        this.onStatus('error', '请输入有效的 B 站直播间号或链接');
        return;
      }
      this.disconnect(true);
      this.running = true;
      this.roomId = parsed;
      this.hostIndex = 0;
      this.retryCount = 0;
      this.msgCount = 0;
      const sid = ++this.sessionId;

      await this._startSession(sid);
    }

    disconnect(silent = false) {
      this.running = false;
      this.sessionId++;
      clearInterval(this.hbTimer);
      clearTimeout(this.reconnectTimer);
      this.hbTimer = null;
      this.reconnectTimer = null;
      if (this.ws) {
        try {
          this.ws.onopen = null;
          this.ws.onmessage = null;
          this.ws.onerror = null;
          this.ws.onclose = null;
          this.ws.close();
        } catch {
          // ignore
        }
        this.ws = null;
      }
      if (!silent) {
        this.onStatus('idle', '未连接');
      }
    }

    async _startSession(sid) {
      if (!this.running || sid !== this.sessionId) return;
      this.onStatus('connecting', `连接房间 ${this.roomId}...`);

      try {
        // 1. Resolve real room ID + live status
        const initRes = await gmGetJson(
          `https://api.live.bilibili.com/room/v1/Room/room_init?id=${this.roomId}`
        );
        if (sid !== this.sessionId) return;
        if (initRes.code !== 0 || !initRes.data?.room_id) {
          throw new Error(initRes.message || '直播间不存在');
        }
        this.realRoomId = initRes.data.room_id;
        const liveStatusText =
          initRes.data.live_status === 1
            ? '直播中'
            : initRes.data.live_status === 2
              ? '轮播中'
              : '未开播';

        // 2. Fetch guest buvid3 + WBI keys + current browser login UID
        const [spiRes, navRes] = await Promise.all([
          gmGetJson('https://api.bilibili.com/x/frontend/finger/spi').catch(() => null),
          gmGetJson('https://api.bilibili.com/x/web-interface/nav'),
        ]);
        if (sid !== this.sessionId) return;

        const uid = Number(navRes?.data?.mid) || 0;
        const buvid3 = spiRes?.data?.b_3 || '';
        const imgUrl = navRes?.data?.wbi_img?.img_url || '';
        const subUrl = navRes?.data?.wbi_img?.sub_url || '';
        const imgKey = imgUrl.slice(imgUrl.lastIndexOf('/') + 1, imgUrl.lastIndexOf('.'));
        const subKey = subUrl.slice(subUrl.lastIndexOf('/') + 1, subUrl.lastIndexOf('.'));
        if (!imgKey || !subKey) {
          throw new Error('获取 WBI 签名密钥失败');
        }

        // 3. Get Danmu WebSocket server & token (let browser attach its own cookies naturally)
        const qs = signWbiParams({ id: this.realRoomId, type: 0 }, imgKey, subKey);
        const infoRes = await gmGetJson(
          `https://api.live.bilibili.com/xlive/web-room/v1/index/getDanmuInfo?${qs}`
        );
        if (sid !== this.sessionId) return;
        if (infoRes.code !== 0 || !infoRes.data?.host_list?.length) {
          throw new Error(infoRes.message || `getDanmuInfo 失败 (${infoRes.code})`);
        }

        // Deduplicate host_list so retries rotate across distinct servers
        const uniqueHosts = [];
        const seenHosts = new Set();
        for (const h of infoRes.data.host_list) {
          const key = `${h.host}:${h.wss_port}`;
          if (!seenHosts.has(key)) {
            seenHosts.add(key);
            uniqueHosts.push(h);
          }
        }
        const host = uniqueHosts[this.hostIndex % uniqueHosts.length];
        const token = infoRes.data.token;
        const wsUrl = `wss://${host.host}:${host.wss_port}/sub`;

        // Rotate (uid, buvid) auth combos on retries to handle browser cookie isolation gracefully
        const mode = this.retryCount % 4;
        const authUid = mode === 0 || mode === 1 ? uid : 0;
        const authBuvid = mode === 0 || mode === 3 ? buvid3 : '';
        this._openWebSocket(sid, wsUrl, token, authBuvid, authUid, liveStatusText);
      } catch (err) {
        if (sid !== this.sessionId) return;
        this._scheduleReconnect(sid, err.message || '连接失败');
      }
    }

    _openWebSocket(sid, wsUrl, token, buvid3, uid, liveStatusText) {
      if (!this.running || sid !== this.sessionId) return;

      const protover = typeof DecompressionStream !== 'undefined' ? 2 : 1;
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      let lastAuthError = '';

      ws.onopen = () => {
        if (sid !== this.sessionId) {
          ws.close();
          return;
        }
        const authPayload = {
          uid,
          roomid: this.realRoomId,
          protover,
          platform: 'web',
          type: 2,
          key: token,
        };
        if (buvid3) authPayload.buvid = buvid3;
        ws.send(encodeBiliPacket(7, authPayload));

        clearInterval(this.hbTimer);
        this.hbTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(encodeBiliPacket(2, '[object Object]'));
          }
        }, 30000);
      };

      ws.onmessage = async (ev) => {
        if (sid !== this.sessionId || !ev.data) return;
        let bytes = null;
        if (typeof ev.data.byteLength === 'number') {
          bytes = ArrayBuffer.isView(ev.data)
            ? new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength)
            : new Uint8Array(ev.data);
        } else if (typeof Blob !== 'undefined' && ev.data instanceof Blob) {
          bytes = new Uint8Array(await ev.data.arrayBuffer());
        }
        if (!bytes) return;
        await decodeBiliPackets(bytes, (msg) => {
          if (sid !== this.sessionId) return;
          if (msg.cmd === '__AUTH_REPLY__') {
            if (msg.data?.code === 0) {
              this.retryCount = 0;
              this.onStatus('connected', `房间 ${this.realRoomId} (${liveStatusText})`);
            } else {
              lastAuthError = `认证失败 code=${msg.data?.code} (uid=${uid})`;
              ws.close();
            }
            return;
          }
          if (typeof msg.cmd === 'string' && msg.cmd.startsWith('DANMU_MSG')) {
            const text = String(msg.info?.[1] || '').trim();
            if (!text) return;
            const colorInt = Number(msg.info?.[0]?.[3]);
            const color =
              Number.isFinite(colorInt) && colorInt > 0
                ? '#' + colorInt.toString(16).padStart(6, '0')
                : '#ffffff';
            this.msgCount++;
            this.onDanmaku({ text, color, source: 'bili' });
          } else if (msg.cmd === 'SUPER_CHAT_MESSAGE' && msg.data?.message) {
            const text = String(msg.data.message).trim();
            if (!text) return;
            this.msgCount++;
            this.onDanmaku({ text: `★ ${text}`, color: '#fde047', source: 'bili' });
          }
        });
      };

      ws.onerror = () => {
        // onclose will trigger reconnect
      };

      ws.onclose = (ev) => {
        clearInterval(this.hbTimer);
        this.hbTimer = null;
        if (!this.running || sid !== this.sessionId) return;
        this.hostIndex++;
        const reason = lastAuthError || `WS 断开 (${ev?.code || 0})`;
        this._scheduleReconnect(sid, reason);
      };
    }

    _scheduleReconnect(sid, reason) {
      if (!this.running || sid !== this.sessionId) return;
      this.retryCount++;
      const delayMs =
        this.retryCount <= 2
          ? 1500
          : Math.min(25000, 3000 * Math.pow(1.6, Math.min(this.retryCount - 2, 5)));
      this.onStatus('reconnecting', `${reason}（${(delayMs / 1000).toFixed(delayMs < 2000 ? 1 : 0)}s 后重试）`);
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = setTimeout(() => {
        this._startSession(sid);
      }, delayMs);
    }
  }

  /* =========================================================================
   * 5. Migu Chatroom Capture (Canvas fillText Hook + DOM Fallback + Picker)
   * ========================================================================= */
  const MIGU_NOISE_RE =
    /进入了直播间|加入了直播间|来到直播间|送出了|送给主播|关注了主播|点亮了|点赞了|欢迎来到|系统提示|官方提示|为主播打call|分享了直播间/;

  const CANVAS_MSG_EVENT = '__MBD_MIGU_CANVAS_MSGS__';
  const WS_MSG_EVENT = '__MBD_MIGU_WS_MSGS__';
  const HOOK_STAT_EVENT = '__MBD_MIGU_HOOK_STAT__';

  function latin1ToBytes(str) {
    const out = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
    return out;
  }

  function base64ToBytes(b64) {
    const clean = String(b64).replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function gunzipToUtf8(bytes) {
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const ab = await new Response(ds.readable).arrayBuffer();
    return new TextDecoder('utf-8').decode(new Uint8Array(ab));
  }

  function readProtoFields(buf, onField) {
    let at = 0;
    const readVarint = () => {
      let value = 0;
      let scale = 1;
      while (at < buf.length) {
        const byte = buf[at++];
        value += (byte & 127) * scale;
        if (byte < 128) return value;
        scale *= 128;
      }
      return null;
    };
    while (at < buf.length) {
      const key = readVarint();
      if (key === null) return;
      const field = Math.floor(key / 8);
      const wire = key % 8;
      if (wire === 0) {
        const val = readVarint();
        if (val === null) return;
        onField(field, val, 0);
      } else if (wire === 2) {
        const len = readVarint();
        if (len === null || len < 0 || at + len > buf.length) return;
        onField(field, buf.subarray(at, at + len), 2);
        at += len;
      } else if (wire === 1) {
        at += 8;
      } else if (wire === 5) {
        at += 4;
      } else {
        return;
      }
    }
  }

  function decodeMiguLiveBroadcast(buf) {
    const decoder = new TextDecoder('utf-8');
    const messages = [];
    readProtoFields(buf, (field, value, wire) => {
      if (field !== 4 || wire !== 2) return;
      const msg = { id: '', time: 0, content: '', extendInfo: '' };
      readProtoFields(value, (f, v, w) => {
        if (f === 17 && w === 2) msg.id = decoder.decode(v);
        else if (f === 18 && w === 0) msg.time = v;
        else if (f === 19 && w === 2) msg.content = decoder.decode(v);
        else if (f === 24 && w === 2) msg.extendInfo = decoder.decode(v);
      });
      const text = msg.content.replace(/\s+/g, ' ').trim();
      if (!text) return;
      let color = '#ffffff';
      if (msg.extendInfo) {
        try {
          const extra = JSON.parse(msg.extendInfo);
          const c = String(extra?.c ?? extra?.textcolor ?? '').trim();
          if (/^#[0-9a-fA-F]{6}$/.test(c)) color = c;
        } catch {
          // keep default white
        }
      }
      const rawKey = msg.id ? `migu:${msg.id}` : `${msg.time}:${text}`;
      messages.push({ raw: rawKey, body: text, color });
    });
    return messages;
  }

  async function decodeMiguPushSvrChat(frame) {
    if (!frame || frame.svrSign !== 'PushSvrChat' || !frame.msg) return [];
    let payload = frame.msg;
    if (frame.compressType === 1 && typeof payload === 'string') {
      if (typeof DecompressionStream === 'undefined') return [];
      let gzBytes = latin1ToBytes(payload);
      if (!(gzBytes[0] === 0x1f && gzBytes[1] === 0x8b)) {
        try {
          const b64Bytes = base64ToBytes(payload);
          if (b64Bytes[0] === 0x1f && b64Bytes[1] === 0x8b) gzBytes = b64Bytes;
        } catch {
          // keep latin1 bytes
        }
      }
      payload = await gunzipToUtf8(gzBytes);
    }
    const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
    const packets = Array.isArray(parsed) ? parsed : [parsed];
    const results = [];
    for (const pkt of packets) {
      if (typeof pkt?.protobuf !== 'string' || !pkt.protobuf) continue;
      let b64 = pkt.protobuf;
      try {
        b64 = decodeURIComponent(b64);
      } catch {
        // use raw string if already decoded
      }
      try {
        const protoBytes = base64ToBytes(b64);
        const items = decodeMiguLiveBroadcast(protoBytes);
        for (const it of items) results.push(it);
      } catch {
        // ignore malformed packet
      }
    }
    return results;
  }

  function tryDecodeBase64Json(str) {
    if (typeof str !== 'string' || str.length < 12 || str.length > 65536) return null;
    const s = str.trim();
    // Base64 of '{"' starts with 'eyJ', '[{"' starts with 'W3si'
    if (!/^(eyJ|W3si)[A-Za-z0-9+/_-]+=*$/.test(s)) return null;
    try {
      const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const text = new TextDecoder('utf-8').decode(bytes);
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  function parseLooseJsonPayloads(rawStr) {
    if (!rawStr || typeof rawStr !== 'string') return [];
    const cleaned = rawStr.replace(/\u0000/g, '').trim();
    if (!cleaned) return [];
    const results = [];

    const b64Obj = tryDecodeBase64Json(cleaned);
    if (b64Obj) {
      results.push(b64Obj);
      return results;
    }

    // Fast path: pure JSON or single prefixed JSON (e.g. Socket.IO "42[...]")
    const firstIdx = cleaned.search(/[{\[]/);
    if (firstIdx >= 0) {
      const candidate = cleaned.slice(firstIdx);
      try {
        results.push(JSON.parse(candidate));
        return results;
      } catch {
        // Fall through to multi-object / line-based parser
      }
    }

    // Line-delimited or concatenated JSON objects
    for (const line of cleaned.split(/\r?\n/)) {
      const idx = line.search(/[{\[]/);
      if (idx < 0) continue;
      try {
        results.push(JSON.parse(line.slice(idx)));
      } catch {
        // ignore non-JSON line
      }
    }
    if (results.length) return results;

    // Balanced brace scan for framed packets with trailing metadata
    if (firstIdx >= 0) {
      let depth = 0;
      let inStr = false;
      let esc = false;
      let start = -1;
      for (let i = firstIdx; i < cleaned.length; i++) {
        const ch = cleaned[i];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
          continue;
        }
        if (ch === '"') {
          inStr = true;
          continue;
        }
        if (ch === '{' || ch === '[') {
          if (depth === 0) start = i;
          depth++;
        } else if (ch === '}' || ch === ']') {
          depth--;
          if (depth === 0 && start >= 0) {
            try {
              results.push(JSON.parse(cleaned.slice(start, i + 1)));
            } catch {
              // ignore
            }
            start = -1;
          }
        }
      }
    }
    return results;
  }

  function isLikelyChatMessageText(v) {
    if (typeof v !== 'string') return false;
    const s = v.replace(/\s+/g, ' ').trim();
    if (!s || s.length > 160) return false;
    if (/^https?:\/\//i.test(s) || /^[{\[]/.test(s)) return false;
    if (/^(ok|success|pong|ping|heartbeat|error|fail|null|true|false|scroll|top|bottom|text|chat|ack|connected|online|offline)$/i.test(s)) {
      return false;
    }
    // Reject technical IDs / uppercase constants / hex tokens / pure timestamps
    if (/^[A-Z0-9_:-]{3,}$/.test(s) && !/^\d{1,2}[-:]\d{1,2}$/.test(s)) return false;
    if (/^[0-9a-f]{16,}$/i.test(s)) return false;
    if (/^\d{8,}$/.test(s)) return false;
    return true;
  }

  function extractMiguChatFromJson(obj, out = [], depth = 0, ctx = { sender: '', isChatSource: false }) {
    if (!obj || depth > 10 || out.length >= 25) return out;
    if (Array.isArray(obj)) {
      for (const item of obj) extractMiguChatFromJson(item, out, depth + 1, ctx);
      return out;
    }
    if (typeof obj !== 'object') return out;

    const strongTextKeys = [
      'msgContent',
      'chatContent',
      'commentContent',
      'danmuContent',
      'barrageContent',
      'barrage',
      'danmu',
      'comment',
      'words',
      'txt',
      'cnt',
      'chat',
      'content',
      'text',
    ];
    const weakTextKeys = ['msg', 'message', 'body', 'val', 'value', 'c', 'm', 't'];
    const userKeys = [
      'nickName',
      'nickname',
      'userName',
      'username',
      'fromUserName',
      'sendUserName',
      'userNick',
      'userNickName',
      'uname',
      'senderName',
      'fromName',
      'authorName',
      'accountName',
      'memberName',
      'name',
      'author',
      'sender',
      'user',
      'from',
      'nick',
      'u',
      'n',
    ];
    const chatMetaKeys = [
      'id',
      'msgId',
      'messageId',
      'chatId',
      'time',
      'timestamp',
      'createTime',
      'sendTime',
      'color',
      'mode',
      'uid',
      'userId',
      'fromUserId',
      'roomId',
    ];

    let sender = '';
    for (const k of userKeys) {
      const val = obj[k];
      if (typeof val === 'string' && val.trim() && val.length <= 40 && !/^https?:\/\//i.test(val)) {
        sender = val.trim();
        break;
      }
      if (val && typeof val === 'object') {
        const nested =
          val.nickName ||
          val.nickname ||
          val.userName ||
          val.username ||
          val.name ||
          val.uname ||
          val.nick;
        if (typeof nested === 'string' && nested.trim() && nested.length <= 40) {
          sender = nested.trim();
          break;
        }
      }
    }
    const effectiveSender = sender || ctx.sender;

    let msgText = '';
    let matchedStrongKey = false;
    for (const k of strongTextKeys) {
      if (typeof obj[k] === 'string' && isLikelyChatMessageText(obj[k])) {
        msgText = obj[k].replace(/\s+/g, ' ').trim();
        matchedStrongKey = true;
        break;
      }
    }
    if (!msgText) {
      for (const k of weakTextKeys) {
        if (typeof obj[k] === 'string' && isLikelyChatMessageText(obj[k])) {
          msgText = obj[k].replace(/\s+/g, ' ').trim();
          break;
        }
      }
    }

    const hasChatMeta = chatMetaKeys.some((k) => obj[k] !== undefined && obj[k] !== null);
    const hasCjk = /[\u4e00-\u9fa5]/.test(msgText);

    if (msgText) {
      const strongEnough =
        Boolean(effectiveSender) ||
        (ctx.isChatSource && matchedStrongKey && (hasChatMeta || hasCjk)) ||
        (matchedStrongKey && hasChatMeta && hasCjk);

      if (strongEnough) {
        const idPart = obj.id || obj.msgId || obj.messageId || obj.time || '';
        const rawKey = effectiveSender
          ? `${effectiveSender}：${msgText}`
          : idPart
            ? `${idPart}:${msgText}`
            : msgText;
        const color =
          typeof obj.color === 'string' && /^#[0-9a-f]{6}$/i.test(obj.color.trim())
            ? obj.color.trim()
            : '#ffffff';
        out.push({ raw: rawKey, body: msgText, color });
      }
    }

    const nextCtx = { sender: effectiveSender, isChatSource: ctx.isChatSource };
    for (const key of Object.keys(obj)) {
      const val = obj[key];
      if (val && typeof val === 'object') {
        extractMiguChatFromJson(val, out, depth + 1, nextCtx);
      } else if (typeof val === 'string' && val.length >= 8) {
        if (val[0] === '{' || val[0] === '[') {
          for (const parsed of parseLooseJsonPayloads(val)) {
            extractMiguChatFromJson(parsed, out, depth + 1, nextCtx);
          }
        } else {
          const b64Obj = tryDecodeBase64Json(val);
          if (b64Obj) {
            extractMiguChatFromJson(b64Obj, out, depth + 1, nextCtx);
          }
        }
      }
    }
    return out;
  }

  function summarizeJsonShape(obj, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 2) return '';
    if (Array.isArray(obj)) {
      return obj.length ? `[${summarizeJsonShape(obj[0], depth + 1)}]` : '[]';
    }
    const keys = Object.keys(obj).slice(0, 8);
    return keys
      .map((k) => {
        const v = obj[k];
        if (v && typeof v === 'object') return `${k}:{${summarizeJsonShape(v, depth + 1)}}`;
        if (typeof v === 'string' && v.length >= 6 && (v[0] === '{' || v[0] === '[')) return `${k}:<json>`;
        return k;
      })
      .join(',');
  }

  function isWhiteLikeColor(style) {
    if (!style || typeof style !== 'string') return true;
    const s = style.trim().toLowerCase();
    if (s === '#fff' || s === '#ffffff' || s === 'white') return true;
    let r = 255;
    let g = 255;
    let b = 255;
    const hex = s.match(/^#([0-9a-f]{6})$/);
    if (hex) {
      r = parseInt(hex[1].slice(0, 2), 16);
      g = parseInt(hex[1].slice(2, 4), 16);
      b = parseInt(hex[1].slice(4, 6), 16);
    } else {
      const rgb = s.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
      if (!rgb) return true;
      r = Number(rgb[1]);
      g = Number(rgb[2]);
      b = Number(rgb[3]);
    }
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    return min >= 185 && max - min <= 35;
  }

  function assembleCanvasDraws(draws) {
    if (!draws || !draws.length) return [];
    // 1. Cluster draws into visual horizontal lines by y coordinate (tolerance <= 6px)
    const sorted = draws.slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
    const lines = [];
    for (const d of sorted) {
      const lastLine = lines[lines.length - 1];
      if (lastLine && Math.abs(d.y - lastLine.y) <= 6) {
        lastLine.items.push(d);
      } else {
        lines.push({ y: d.y, items: [d] });
      }
    }

    // 2. Build text & nickname/body metadata for each visual line
    const builtLines = [];
    for (const line of lines) {
      line.items.sort((a, b) => a.x - b.x);
      let full = '';
      let whiteOnly = '';
      let hasNonWhite = false;
      let firstNonEmptyIsNick = false;
      let seenFirst = false;

      for (const it of line.items) {
        const txt = String(it.text || '');
        if (!txt) continue;
        const white = isWhiteLikeColor(it.fillStyle);
        if (!seenFirst && txt.trim()) {
          seenFirst = true;
          firstNonEmptyIsNick = !white;
        }
        if (!white && txt.trim()) hasNonWhite = true;
        full += txt;
        if (white) whiteOnly += txt;
      }

      full = full.replace(/\s+/g, ' ').trim();
      whiteOnly = whiteOnly.replace(/\s+/g, ' ').trim();
      if (!full) continue;

      const startsWithColonNick =
        !/^\d{1,2}[:：]\d{1,2}/.test(full) && /^.{1,26}[:：]\s*\S/.test(full);
      builtLines.push({
        y: line.y,
        full,
        whiteOnly,
        startsNew: firstNonEmptyIsNick || startsWithColonNick,
        hasNonWhite,
      });
    }

    // 3. Merge wrapped continuation lines into complete chat messages
    const messages = [];
    for (const ln of builtLines) {
      const prev = messages[messages.length - 1];
      const dy = prev ? ln.y - prev.lastY : Infinity;
      if (prev && !ln.startsNew && dy >= 0 && dy <= 60) {
        prev.raw += ln.full;
        if (ln.whiteOnly) prev.body += ln.whiteOnly;
        prev.lastY = ln.y;
      } else {
        messages.push({
          raw: ln.full,
          body: ln.hasNonWhite && ln.whiteOnly ? ln.whiteOnly : ln.full,
          lastY: ln.y,
        });
      }
    }
    return messages;
  }

  function installMainWorldCanvasHook() {
    const hookSource = `(() => {
      if (window.__MBD_MAIN_HOOKED__) return;
      window.__MBD_MAIN_HOOKED__ = true;

      const CANVAS_KEY = ${JSON.stringify(CANVAS_MSG_EVENT)};
      const WS_KEY = ${JSON.stringify(WS_MSG_EVENT)};
      const STAT_KEY = ${JSON.stringify(HOOK_STAT_EVENT)};
      const stats = { fill: 0, offFill: 0, draw: 0, wsText: 0, wsBin: 0 };

      function post(payload) {
        try {
          window.postMessage(payload, '*');
        } catch {}
      }

      const canvasState = new WeakMap();
      const detachedDraws = new WeakMap();

      function isChatCanvas(canvas) {
        if (!canvas || canvas.tagName !== 'CANVAS') return false;
        if (canvas.dataset && canvas.dataset.mbdChatCanvas === '1') return true;
        if (typeof canvas.closest === 'function') {
          if (canvas.closest('.chat-room-canvas, .chatroom-wrapper, [class*="chat-room"], [class*="chatroom"]')) {
            return true;
          }
        }
        return false;
      }

      function getState(canvas) {
        let st = canvasState.get(canvas);
        if (!st) {
          st = { draws: [], timer: null, lastY: -1 };
          canvasState.set(canvas, st);
        }
        return st;
      }

      function flushCanvas(canvas, st) {
        if (st.timer) {
          clearTimeout(st.timer);
          st.timer = null;
        }
        if (!st.draws.length) return;
        const batch = st.draws;
        st.draws = [];
        st.lastY = -1;
        post({ type: CANVAS_KEY, draws: batch });
      }

      function patchContextProto(proto, isOffscreen) {
        if (!proto || typeof proto.fillText !== 'function') return;
        const origFillText = proto.fillText;
        const origClearRect = proto.clearRect;
        const origDrawImage = proto.drawImage;

        if (typeof origClearRect === 'function') {
          proto.clearRect = function (x, y, w, h) {
            try {
              const canvas = this.canvas;
              if (canvas) {
                if (isOffscreen || canvas.isConnected === false) {
                  if (w >= (canvas.width || 1) * 0.5 && h >= (canvas.height || 1) * 0.3) {
                    detachedDraws.set(canvas, []);
                  }
                } else if (isChatCanvas(canvas) && w >= canvas.width * 0.5 && h >= canvas.height * 0.3) {
                  const st = getState(canvas);
                  if (st.draws.length) flushCanvas(canvas, st);
                }
              }
            } catch {}
            return origClearRect.apply(this, arguments);
          };
        }

        proto.fillText = function (text, x, y) {
          try {
            const canvas = this.canvas;
            if (text !== undefined && text !== null && canvas) {
              const str = String(text);
              if (str) {
                const entry = {
                  text: str,
                  x: Number(x) || 0,
                  y: Number(y) || 0,
                  fillStyle: typeof this.fillStyle === 'string' ? this.fillStyle : '#ffffff',
                };
                if (!isOffscreen && isChatCanvas(canvas)) {
                  stats.fill++;
                  const st = getState(canvas);
                  if (st.lastY >= 0 && entry.y < st.lastY - 120 && st.draws.length >= 6) {
                    flushCanvas(canvas, st);
                  }
                  st.lastY = entry.y;
                  st.draws.push(entry);
                  if (st.timer) clearTimeout(st.timer);
                  st.timer = setTimeout(() => flushCanvas(canvas, st), 70);
                } else if (isOffscreen || canvas.isConnected === false) {
                  stats.offFill++;
                  let list = detachedDraws.get(canvas);
                  if (!list) {
                    list = [];
                    detachedDraws.set(canvas, list);
                  }
                  if (list.length < 500) list.push(entry);
                }
              }
            }
          } catch {}
          return origFillText.apply(this, arguments);
        };

        if (typeof origDrawImage === 'function' && !isOffscreen) {
          proto.drawImage = function (src) {
            try {
              const dst = this.canvas;
              if (src && dst && isChatCanvas(dst)) {
                const srcDraws = detachedDraws.get(src);
                if (srcDraws && srcDraws.length) {
                  stats.draw++;
                  // Determine destination offset (dx, dy) from drawImage overload (3, 5, or 9 args)
                  const dx = arguments.length === 9 ? Number(arguments[5]) || 0 : Number(arguments[1]) || 0;
                  const dy = arguments.length === 9 ? Number(arguments[6]) || 0 : Number(arguments[2]) || 0;
                  const st = getState(dst);
                  for (const d of srcDraws) {
                    st.draws.push({
                      text: d.text,
                      x: d.x + dx,
                      y: d.y + dy,
                      fillStyle: d.fillStyle,
                    });
                  }
                  if (st.timer) clearTimeout(st.timer);
                  st.timer = setTimeout(() => flushCanvas(dst, st), 70);
                }
              }
            } catch {}
            return origDrawImage.apply(this, arguments);
          };
        }
      }

      patchContextProto(window.CanvasRenderingContext2D && window.CanvasRenderingContext2D.prototype, false);
      if (typeof window.OffscreenCanvasRenderingContext2D === 'function') {
        patchContextProto(window.OffscreenCanvasRenderingContext2D.prototype, true);
      }

      // Passive read-only tap on Migu's own WebSocket incoming chat frames (ignores Bilibili WS)
      const NativeWS = window.WebSocket;
      if (typeof NativeWS === 'function') {
        const WrappedWS = function (url, protocols) {
          const ws = protocols !== undefined ? new NativeWS(url, protocols) : new NativeWS(url);
          const urlStr = String(url || '');
          if (!/chat\\.bilibili\\.com/i.test(urlStr)) {
            ws.addEventListener('message', (ev) => {
              try {
                if (typeof ev.data === 'string' && ev.data.length >= 2) {
                  stats.wsText++;
                  post({ type: WS_KEY, transport: 'ws', url: urlStr, payload: ev.data });
                } else if (ev.data && typeof ev.data.byteLength === 'number') {
                  stats.wsBin++;
                  try {
                    const txt = new TextDecoder('utf-8').decode(new Uint8Array(ev.data));
                    if (txt && /[{\\[]/.test(txt)) {
                      post({ type: WS_KEY, transport: 'ws-bin', url: urlStr, payload: txt });
                    }
                  } catch {}
                } else if (typeof Blob !== 'undefined' && ev.data instanceof Blob) {
                  stats.wsBin++;
                  ev.data.text().then((txt) => {
                    if (txt && /[{\\[]/.test(txt)) {
                      post({ type: WS_KEY, transport: 'ws-blob', url: urlStr, payload: txt });
                    }
                  }).catch(() => {});
                }
              } catch {}
            });
          }
          return ws;
        };
        WrappedWS.prototype = NativeWS.prototype;
        Object.setPrototypeOf(WrappedWS, NativeWS);
        window.WebSocket = WrappedWS;
      }

      // Passive read-only tap on EventSource (SSE) if used for chat
      const NativeES = window.EventSource;
      if (typeof NativeES === 'function') {
        const WrappedES = function (url, conf) {
          const es = conf !== undefined ? new NativeES(url, conf) : new NativeES(url);
          const urlStr = String(url || '');
          es.addEventListener('message', (ev) => {
            try {
              if (typeof ev.data === 'string' && ev.data.length >= 6) {
                stats.wsText++;
                post({ type: WS_KEY, transport: 'sse', url: urlStr, payload: ev.data });
              }
            } catch {}
          });
          return es;
        };
        WrappedES.prototype = NativeES.prototype;
        Object.setPrototypeOf(WrappedES, NativeES);
        window.EventSource = WrappedES;
      }

      // Passive read-only tap on Migu chat HTTP fallback endpoints (e.g. msg-chat / chatcache)
      const chatApiRe = /msg-chat|chatcache|chatroom|livechat|chat\\/|danmu|barrage|comment|bullet|getmsg|pullmsg/i;
      if (typeof window.fetch === 'function') {
        const origFetch = window.fetch;
        window.fetch = function (input) {
          const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
          const p = origFetch.apply(this, arguments);
          if (chatApiRe.test(urlStr) && !/bilibili\\.com/i.test(urlStr)) {
            p.then((res) => {
              if (!res || typeof res.clone !== 'function') return;
              return res.clone().text().then((txt) => {
                if (txt && txt.length >= 10) {
                  post({ type: WS_KEY, transport: 'http', url: urlStr, payload: txt });
                }
              });
            }).catch(() => {});
          }
          return p;
        };
      }
      if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {
        const xhrProto = window.XMLHttpRequest.prototype;
        const origOpen = xhrProto.open;
        const origSend = xhrProto.send;
        xhrProto.open = function (_method, url) {
          this.__mbdUrl = String(url || '');
          return origOpen.apply(this, arguments);
        };
        xhrProto.send = function () {
          if (this.__mbdUrl && chatApiRe.test(this.__mbdUrl) && !/bilibili\\.com/i.test(this.__mbdUrl)) {
            this.addEventListener('load', function () {
              try {
                if (typeof this.responseText === 'string' && this.responseText.length >= 10) {
                  post({ type: WS_KEY, transport: 'http', url: this.__mbdUrl, payload: this.responseText });
                }
              } catch {}
            });
          }
          return origSend.apply(this, arguments);
        };
      }

      post({ type: STAT_KEY, stats });
      setInterval(() => post({ type: STAT_KEY, stats }), 3000);
    })();`;

    try {
      const s = document.createElement('script');
      s.textContent = hookSource;
      (document.documentElement || document.head).appendChild(s);
      s.remove();
    } catch {
      // ignore CSP restriction if any
    }
  }

  function buildCssSelector(el) {
    if (!el || el === document.body || el === document.documentElement) return '';
    if (el.id && /^[a-zA-Z][\w-]*$/.test(el.id) && document.querySelectorAll(`#${el.id}`).length === 1) {
      return `#${el.id}`;
    }
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur !== document.body && depth < 5) {
      let seg = cur.tagName.toLowerCase();
      if (cur.id && /^[a-zA-Z][\w-]*$/.test(cur.id)) {
        seg = `#${cur.id}`;
        parts.unshift(seg);
        break;
      }
      const clsList = Array.from(cur.classList || []).filter(
        (c) => c.length >= 2 && c.length <= 40 && !/^mbd-/.test(c) && !/active|hover|focus|show|hide/.test(c)
      );
      if (clsList.length) {
        seg += '.' + clsList.slice(0, 2).map((c) => CSS.escape(c)).join('.');
      } else if (cur.parentElement) {
        const siblings = Array.from(cur.parentElement.children).filter(
          (s) => s.tagName === cur.tagName
        );
        if (siblings.length > 1) {
          seg += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
        }
      }
      parts.unshift(seg);
      const candidate = parts.join(' > ');
      try {
        if (document.querySelectorAll(candidate).length === 1) return candidate;
      } catch {
        // continue walking up
      }
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(' > ');
  }

  function scoreMessageListElement(el) {
    if (!el || !el.children) return { score: 0, count: 0, colonRows: 0 };
    const kids = Array.from(el.children).filter(
      (c) =>
        c.tagName !== 'STYLE' &&
        c.tagName !== 'SCRIPT' &&
        c.tagName !== 'INPUT' &&
        c.tagName !== 'TEXTAREA' &&
        c.tagName !== 'BUTTON'
    );
    if (kids.length < 2 || kids.length > 600) return { score: 0, count: 0, colonRows: 0 };

    let msgRows = 0;
    let colonRows = 0;
    let giantRows = 0;
    for (const row of kids) {
      const t = (row.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t) continue;
      if (t.length > 220) {
        giantRows++;
        continue;
      }
      if (t.length >= 2) {
        msgRows++;
        if (/^.{1,28}[:：]\s*\S/.test(t)) {
          colonRows++;
        }
      }
    }
    if (msgRows < 2) return { score: 0, count: 0, colonRows: 0 };
    const score = colonRows * 6 + msgRows * 2 - giantRows * 25;
    return { score, count: msgRows, colonRows };
  }

  function isElementVisibleOnScreen(el) {
    if (!el) return false;
    if (typeof getComputedStyle === 'function') {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) {
        return false;
      }
      if ('offsetParent' in el && el.offsetParent === null && cs.position !== 'fixed') {
        return false;
      }
    }
    if (typeof el.getBoundingClientRect === 'function') {
      const rect = el.getBoundingClientRect();
      if (rect.width < 100 || rect.height < 100) return false;
      const vw = typeof window !== 'undefined' && window.innerWidth ? window.innerWidth : 1920;
      const vh = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 1080;
      if (rect.right <= 20 || rect.left >= vw - 20 || rect.bottom <= 20 || rect.top >= vh - 20) {
        return false;
      }
    }
    return true;
  }

  function findBestMessageList(rootEl, excludeRoot) {
    if (!rootEl) return null;
    const candidates = [rootEl];
    if (typeof rootEl.querySelectorAll === 'function') {
      const desc = rootEl.querySelectorAll('div, ul, ol, section');
      for (const d of desc) candidates.push(d);
    }

    let best = null;
    for (const el of candidates) {
      if (el.closest?.('#mbd-root')) continue;
      if (excludeRoot && (el === excludeRoot || excludeRoot.contains?.(el))) continue;
      // Only bind to a currently visible list (skips hidden tabs like "全站直播")
      if (!isElementVisibleOnScreen(el)) continue;

      const metrics = scoreMessageListElement(el);
      if (metrics.score <= 0) continue;
      // When scanning the whole page, require strong chat-message evidence (at least 2 colon rows or chat-like class)
      if (rootEl === document.body) {
        const attr = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''}`;
        const hasChatHint = /chat|comment|danmu|danmaku|barrage|msg|message|interact|bullet|discuss/i.test(attr);
        if (metrics.colonRows < 2 && !hasChatHint) continue;
        const rect = el.getBoundingClientRect?.();
        if (rect && rect.width > window.innerWidth * 0.65) continue;
      }
      if (!best || metrics.score > best.score) {
        best = { el, ...metrics };
      }
    }
    return best;
  }

  function extractChatRowTexts(listEl) {
    if (!listEl) return [];
    const results = [];
    const kids = Array.from(listEl.children || []);
    if (kids.length >= 2) {
      for (const row of kids) {
        // Use textContent (not innerText) so messages are STILL captured while hidden in fullscreen!
        const raw = (row.textContent || '').replace(/\s+/g, ' ').trim();
        if (raw && raw.length <= 220) results.push(raw);
      }
    } else {
      const rawAll = listEl.textContent || '';
      for (const line of rawAll.split(/\n+/)) {
        const t = line.replace(/\s+/g, ' ').trim();
        if (t && t.length <= 220) results.push(t);
      }
    }
    return results;
  }

  function normalizeMiguChatText(nodeOrText) {
    if (!nodeOrText) return '';
    let text = '';
    if (typeof nodeOrText === 'string') {
      text = nodeOrText;
    } else if (nodeOrText.nodeType === Node.ELEMENT_NODE) {
      const candidates = nodeOrText.querySelectorAll(
        '[class*="content"], [class*="msg"], [class*="message"], [class*="word"], [class*="danmu"], [class*="comment"]'
      );
      let picked = null;
      for (const el of candidates) {
        const cls = typeof el.className === 'string' ? el.className : '';
        if (/name|nick|user|avatar|level|badge|icon|time|tag/i.test(cls)) continue;
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t && t.length <= 140) {
          picked = t;
        }
      }
      text = picked || nodeOrText.textContent || '';
    } else if (nodeOrText.nodeType === Node.TEXT_NODE) {
      text = nodeOrText.textContent || '';
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (!text || text.length > 160) return '';
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(text)) return '';
    // Strip leading "nickname:" prefix (e.g. "Fabrizio Romano：前几场早点上...")
    const colonIdx = text.search(/[:：]\s*/);
    if (colonIdx > 0 && colonIdx <= 28 && text.length - colonIdx > 1) {
      const after = text.slice(colonIdx + 1).trim();
      if (after) text = after;
    }
    if (!text || text.length > 140 || /^\d{1,2}:\d{2}(:\d{2})?$/.test(text)) return '';
    return text;
  }

  class MiguChatObserver {
    constructor({ onDanmaku, onStatus, getExcludeRoot }) {
      this.onDanmaku = onDanmaku;
      this.onStatus = onStatus;
      this.getExcludeRoot = getExcludeRoot;
      this.observer = null;
      this.targetEl = null;
      this.listEl = null;
      this.scanTimer = null;
      this.diffTimer = null;
      this.debounceTimer = null;
      this.seenRawQueue = [];
      this.seenRawSet = new Set();
      this.recentTextMap = new Map();
      this.msgCount = 0;
      this.lastSample = '';
      this.enabled = false;
      this.picking = false;
      this._pickerCleanup = null;
      this._attachMode = '自动识别';
      this.canvasActive = false;
      this.hasCanvasBaseline = false;
      this.wsActive = false;
      this.wsLiveMatched = 0;
      this.httpHistoryLoaded = false;
      this.hookReady = false;
      this.hookStats = null;
      this.lastWsDebug = '';
      this._onWindowMessage = (ev) => this._handleHookMessage(ev);
    }

    start() {
      this.enabled = true;
      installMainWorldCanvasHook();
      window.addEventListener('message', this._onWindowMessage);
      this._tryAttach();
      clearInterval(this.scanTimer);
      this.scanTimer = setInterval(() => {
        if (!this.enabled) return;
        if (this.canvasActive || this.wsActive) return;
        if (!this.listEl || !document.contains(this.listEl)) {
          this._tryAttach();
        }
      }, 2000);
    }

    stop() {
      this.enabled = false;
      window.removeEventListener('message', this._onWindowMessage);
      clearInterval(this.scanTimer);
      this.scanTimer = null;
      this.canvasActive = false;
      this.hasCanvasBaseline = false;
      this.wsActive = false;
      this._detach();
      this.onStatus('idle', '已关闭');
    }

    async _handleHookMessage(ev) {
      if (!this.enabled) return;
      const data = ev?.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === HOOK_STAT_EVENT && data.stats) {
        this.hookReady = true;
        this.hookStats = data.stats;
        if (!this.canvasActive && this.wsLiveMatched === 0 && !this.listEl) {
          const s = data.stats;
          const dbg = this.lastWsDebug ? ` ${this.lastWsDebug}` : '';
          const prefix = this.httpHistoryLoaded ? `已载入历史｜WS待匹配` : `待机`;
          this.onStatus(
            'waiting',
            `${prefix} [ws:${s.wsText}/${s.wsBin}${dbg}]`
          );
        }
        return;
      }

      if (data.type === WS_MSG_EVENT && typeof data.payload === 'string') {
        const transport = data.transport || 'ws';
        const urlStr = String(data.url || '');
        const isChatSource = /chat|push|danmu|barrage|im|msg|comment/i.test(urlStr);
        const payloads = parseLooseJsonPayloads(data.payload);
        let totalFound = 0;
        const foundMsgs = [];
        for (const parsed of payloads) {
          // 1. Native Migu wsschatpush.miguvideo.com PushSvrChat (gzip + LiveBroadcast protobuf)
          if (parsed?.svrSign === 'PushSvrChat') {
            try {
              const pushMsgs = await decodeMiguPushSvrChat(parsed);
              for (const m of pushMsgs) foundMsgs.push(m);
              totalFound += pushMsgs.length;
            } catch {
              // ignore single corrupt push frame
            }
            continue;
          }
          // 2. Generic JSON chatroom / HTTP history payloads
          const msgs = extractMiguChatFromJson(parsed, [], 0, { sender: '', isChatSource });
          if (!msgs.length) continue;
          totalFound += msgs.length;
          for (const m of msgs) foundMsgs.push(m);
        }

        if (totalFound > 0) {
          if (transport === 'http') {
            this.httpHistoryLoaded = true;
            this._attachMode = 'HTTP聊天';
            // For initial large history dump, remember all as baseline and only scroll the newest 3
            const fresh = foundMsgs.filter((m) => this._rememberRaw(m.raw));
            const toEmit = fresh.length > 6 ? fresh.slice(-3) : fresh;
            for (const m of toEmit) this._emitRawMessage(m.raw, m.body, m.color);
          } else {
            this.wsActive = true;
            this.wsLiveMatched += totalFound;
            this._attachMode = 'WS实时';
            this._detach();
            for (const m of foundMsgs) {
              if (this._rememberRaw(m.raw)) {
                this._emitRawMessage(m.raw, m.body, m.color);
              }
            }
          }
        } else if (transport !== 'http' && this.wsLiveMatched === 0) {
          const isHeartbeat = payloads.some((p) => p?.msg?.data?.hbK || p?.msg?.data?.HLT);
          if (!isHeartbeat || !this.lastWsDebug) {
            const host = urlStr.replace(/^wss?:\/\/|^https?:\/\//i, '').split('/')[0].slice(0, 26);
            const shape = payloads.length
              ? summarizeJsonShape(payloads[0]).slice(0, 64)
              : `raw(${data.payload.length}):${data.payload.replace(/\s+/g, ' ').slice(0, 28)}`;
            this.lastWsDebug = `${host || transport}=>${shape}`;
          }
        }
        return;
      }

      if (data.type !== CANVAS_MSG_EVENT || !Array.isArray(data.draws)) return;
      if (this.wsActive) return;

      const assembled = assembleCanvasDraws(data.draws);
      if (!assembled.length) return;

      if (!this.canvasActive) {
        this.canvasActive = true;
        this._attachMode = '画布拦截';
        this._detach();
      }

      if (!this.hasCanvasBaseline) {
        this.hasCanvasBaseline = true;
        for (const m of assembled) {
          this._rememberRaw(m.raw);
        }
        const last = assembled[assembled.length - 1];
        const preview = normalizeMiguChatText(last.body || last.raw);
        this.lastSample = preview;
        const hint = preview ? `｜最近：${preview.slice(0, 14)}` : '';
        this.onStatus('connected', `画布监听中（${assembled.length}条${hint}）`);
        return;
      }

      const fresh = [];
      for (const m of assembled) {
        if (this._rememberRaw(m.raw)) {
          fresh.push(m);
        }
      }
      // Cap burst per frame so manual scrolling up/down doesn't flood old history
      const toEmit = fresh.length > 6 ? fresh.slice(-6) : fresh;
      for (const m of toEmit) {
        this._emitRawMessage(m.raw, m.body);
      }
    }

    _detach() {
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      clearInterval(this.diffTimer);
      clearTimeout(this.debounceTimer);
      this.diffTimer = null;
      this.debounceTimer = null;
      this.targetEl = null;
      this.listEl = null;
    }

    _rememberRaw(raw) {
      if (this.seenRawSet.has(raw)) return false;
      this.seenRawSet.add(raw);
      this.seenRawQueue.push(raw);
      if (this.seenRawQueue.length > 400) {
        const old = this.seenRawQueue.shift();
        this.seenRawSet.delete(old);
      }
      return true;
    }

    _tryAttach() {
      if (!this.enabled || this.canvasActive || this.wsActive) return;

      // Prefer Migu's <canvas> chatroom if present on page
      const chatCanvas = document.querySelector(
        '.chat-room-canvas canvas, .chatroom-wrapper canvas, [class*="chat-room"] canvas'
      );
      if (chatCanvas) {
        chatCanvas.dataset.mbdChatCanvas = '1';
        if (!this.hookReady) {
          this.onStatus('waiting', '已发现画布聊天室，等待主环境钩子响应 [hook:pending]');
        }
        return;
      }

      const excludeRoot = this.getExcludeRoot();
      let picked = null;
      let isManual = false;

      if (config.miguChatSelector) {
        try {
          const saved = document.querySelector(config.miguChatSelector);
          if (saved) {
            const inner = findBestMessageList(saved, excludeRoot);
            if (inner && inner.score >= 8) {
              picked = inner;
              isManual = true;
            }
          }
        } catch {
          // ignore invalid saved selector and fall back to auto detection
        }
      }

      if (!picked) {
        picked = findBestMessageList(document.body, excludeRoot);
      }

      if (!picked) {
        this.onStatus('waiting', '未检测到聊天室消息列表，可点「点选聊天室」绑定');
        return;
      }
      if (picked.el === this.listEl) return;
      this._attachTo(picked.el, isManual);
    }

    _attachTo(listEl, isManual) {
      this._detach();
      this.targetEl = listEl;
      this.listEl = listEl;
      this._attachMode = isManual ? '手动点选' : '自动识别';
      this.seenRawQueue = [];
      this.seenRawSet.clear();

      // Snapshot existing messages as baseline so we only stream NEW arrivals
      const initialRows = extractChatRowTexts(listEl);
      for (const raw of initialRows) {
        this._rememberRaw(raw);
      }
      const lastPreview = initialRows.length ? normalizeMiguChatText(initialRows[initialRows.length - 1]) : '';
      this.lastSample = lastPreview;

      const scheduleScan = () => {
        if (!this.enabled) return;
        clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => this._scanDiff(), 60);
      };

      this.observer = new MutationObserver(scheduleScan);
      this.observer.observe(listEl, { childList: true, subtree: true, characterData: true });

      // Periodic diff fallback catches virtualized / framework-batched updates reliably
      this.diffTimer = setInterval(() => {
        if (this.enabled) this._scanDiff();
      }, 400);

      const sampleHint = lastPreview ? `｜最近：${lastPreview.slice(0, 14)}` : '';
      this.onStatus('connected', `已绑定（${this._attachMode}，${initialRows.length}条${sampleHint}）`);
    }

    _scanDiff() {
      if (!this.enabled || !this.listEl) return;
      const rows = extractChatRowTexts(this.listEl);
      for (const raw of rows) {
        if (!this._rememberRaw(raw)) continue;
        this._emitRawMessage(raw);
      }
    }

    _emitRawMessage(raw, preferredBody = '', color = '#ffffff') {
      if (!raw) return;
      if (config.miguFilterNoise && MIGU_NOISE_RE.test(raw)) return;
      const text = normalizeMiguChatText(preferredBody || raw) || normalizeMiguChatText(raw);
      if (!text) return;
      if (config.miguFilterNoise && MIGU_NOISE_RE.test(text)) return;

      const now = Date.now();
      const last = this.recentTextMap.get(text);
      if (last && now - last < 800) return;
      this.recentTextMap.set(text, now);
      if (this.recentTextMap.size > 150) {
        for (const [k, ts] of this.recentTextMap) {
          if (now - ts > 4000) this.recentTextMap.delete(k);
        }
      }

      this.msgCount++;
      this.lastSample = text;
      this.onStatus('connected', `运行中（${this._attachMode}｜最新：${text.slice(0, 14)}）`);
      this.onDanmaku({ text, color: color || '#ffffff', source: 'migu' });
    }

    startPicker(onDone) {
      if (this.picking) return;
      this.picking = true;

      const banner = document.createElement('div');
      banner.id = 'mbd-picker-banner';
      banner.textContent = '🎯 请点击咪咕聊天室的消息列表区域（按 ESC 取消）';
      document.body.appendChild(banner);

      let hovered = null;
      const clearHover = () => {
        if (hovered) {
          hovered.classList.remove('mbd-picker-highlight');
          hovered = null;
        }
      };

      const cleanup = () => {
        this.picking = false;
        clearHover();
        banner.remove();
        document.removeEventListener('mousemove', onMove, true);
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('keydown', onKey, true);
        this._pickerCleanup = null;
      };

      const onMove = (e) => {
        const target = e.target;
        if (!target || target.closest('#mbd-root') || target === banner) return;
        if (hovered !== target) {
          clearHover();
          hovered = target;
          hovered.classList.add('mbd-picker-highlight');
        }
      };

      const onClick = (e) => {
        const target = e.target;
        if (!target || target.closest('#mbd-root') || target === banner) return;
        e.preventDefault();
        e.stopPropagation();

        // Support manually picking a <canvas> chatroom directly
        const pickedCanvas =
          target.tagName === 'CANVAS' ? target : target.querySelector?.('canvas');
        if (pickedCanvas) {
          installMainWorldCanvasHook();
          pickedCanvas.dataset.mbdChatCanvas = '1';
          this.canvasActive = false;
          this.hasCanvasBaseline = false;
          cleanup();
          this.enabled = true;
          this.onStatus('connected', '已手动锁定画布聊天室，等待新消息...');
          if (onDone) onDone('canvas');
          return;
        }

        // Walk strictly UP from clicked element (never scanning sibling tabs like "全站直播")
        let listEl = null;
        let cur = target;
        for (let i = 0; i < 7 && cur && cur !== document.body; i++) {
          const m = scoreMessageListElement(cur);
          if (m.score > 0 && (m.colonRows >= 2 || m.count >= 4)) {
            listEl = cur;
            break;
          }
          cur = cur.parentElement;
        }
        if (!listEl) {
          const found = findBestMessageList(target, this.getExcludeRoot());
          listEl = found ? found.el : target.parentElement || target;
        }

        const selector = buildCssSelector(listEl);
        config.miguChatSelector = selector;
        config.miguEnabled = true;
        saveConfig(config);
        cleanup();
        this.enabled = true;
        this._attachTo(listEl, true);
        if (onDone) onDone(selector);
      };

      const onKey = (e) => {
        if (e.key === 'Escape') {
          cleanup();
          if (onDone) onDone(null);
        }
      };

      document.addEventListener('mousemove', onMove, true);
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKey, true);
      this._pickerCleanup = cleanup;
    }

    cancelPicker() {
      if (this._pickerCleanup) this._pickerCleanup();
    }
  }

  /* =========================================================================
   * 6. High-Performance Multi-Track Danmaku Renderer + Anti-Spoiler Queue
   * ========================================================================= */
  class DanmakuEngine {
    constructor() {
      this.stage = document.createElement('div');
      this.stage.id = 'mbd-stage';
      this.tracks = [];
      this.activeNodes = new Set();
      this.delayedTimers = new Set();
      this.stageWidth = 960;
      this.stageHeight = 540;
      this.resizeObserver = null;

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const cr = entry.contentRect;
            if (cr.width > 0 && cr.height > 0) {
              this.stageWidth = cr.width;
              this.stageHeight = cr.height;
              this._syncTracks();
            }
          }
        });
        this.resizeObserver.observe(this.stage);
      }
    }

    mountTo(container) {
      if (!container || container === this.stage.parentElement) return;
      container.appendChild(this.stage);
      const rect = container.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        this.stageWidth = rect.width;
        this.stageHeight = rect.height;
      }
      this._syncTracks();
    }

    _syncTracks() {
      const lineHeight = Math.round(config.fontSize * 1.38);
      const usableHeight = Math.max(lineHeight, Math.floor(this.stageHeight * config.areaRatio));
      const count = Math.max(1, Math.floor(usableHeight / lineHeight));
      while (this.tracks.length < count) {
        this.tracks.push({ launchTime: 0, width: 0, velocity: 1 });
      }
      if (this.tracks.length > count) {
        this.tracks.length = count;
      }
    }

    enqueue(item) {
      if (!config.enabled) return;
      const delayMs =
        item.source === 'bili' && !item.immediate ? Math.max(0, Math.round(config.biliDelaySec * 1000)) : 0;

      if (delayMs > 0) {
        const timer = setTimeout(() => {
          this.delayedTimers.delete(timer);
          this._renderNow(item);
        }, delayMs);
        this.delayedTimers.add(timer);
      } else {
        this._renderNow(item);
      }
    }

    getBufferedCount() {
      return this.delayedTimers.size;
    }

    clearBuffer() {
      for (const t of this.delayedTimers) clearTimeout(t);
      this.delayedTimers.clear();
    }

    clearScreen() {
      for (const el of this.activeNodes) {
        el.remove();
      }
      this.activeNodes.clear();
      for (const tr of this.tracks) {
        tr.launchTime = 0;
        tr.width = 0;
      }
    }

    _pickTrack(itemWidth, durationSec) {
      this._syncTracks();
      const now = performance.now() / 1000;
      const W = Math.max(300, this.stageWidth);
      const gap = 28;
      const vNew = (W + itemWidth) / durationSec;

      let bestIdx = 0;
      let bestWait = Infinity;

      for (let i = 0; i < this.tracks.length; i++) {
        const tr = this.tracks[i];
        if (!tr.launchTime) {
          return i;
        }
        const tEntryClear = tr.launchTime + (tr.width + gap) / tr.velocity;
        const tCatchupClear = tr.launchTime + durationSec - (W - gap) / vNew;
        const readyAt = Math.max(tEntryClear, tCatchupClear);
        if (now >= readyAt) {
          return i;
        }
        const wait = readyAt - now;
        if (wait < bestWait) {
          bestWait = wait;
          bestIdx = i;
        }
      }
      return bestIdx;
    }

    _renderNow(item) {
      if (!config.enabled || document.hidden || !this.stage.isConnected) return;
      if (this.activeNodes.size >= config.maxOnScreen) return;

      const el = document.createElement('span');
      el.className = 'mbd-item';
      el.style.fontSize = `${config.fontSize}px`;
      el.style.opacity = String(config.opacity);
      el.style.color = config.keepColor && item.color ? item.color : '#ffffff';

      if (config.showSourceTag && item.source) {
        const tag = document.createElement('span');
        tag.className = `mbd-src-tag mbd-src-${item.source}`;
        tag.textContent = item.source === 'bili' ? 'B' : '咪';
        el.appendChild(tag);
      }
      el.appendChild(document.createTextNode(item.text));

      // Place offscreen first to measure exact pixel width
      el.style.transform = `translate3d(${this.stageWidth + 20}px, 0, 0)`;
      this.stage.appendChild(el);
      const itemWidth = el.offsetWidth || item.text.length * config.fontSize;

      const durationSec = Math.max(3, Number(config.durationSec) || 9);
      const trackIdx = this._pickTrack(itemWidth, durationSec);
      const lineHeight = Math.round(config.fontSize * 1.38);
      el.style.top = `${8 + trackIdx * lineHeight}px`;

      const W = Math.max(300, this.stageWidth);
      const now = performance.now() / 1000;
      this.tracks[trackIdx] = {
        launchTime: now,
        width: itemWidth,
        velocity: (W + itemWidth) / durationSec,
      };

      this.activeNodes.add(el);
      const cleanup = () => {
        this.activeNodes.delete(el);
        el.remove();
      };

      if (typeof el.animate === 'function') {
        const anim = el.animate(
          [
            { transform: `translate3d(${W + 12}px, 0, 0)` },
            { transform: `translate3d(${-itemWidth - 24}px, 0, 0)` },
          ],
          {
            duration: durationSec * 1000,
            easing: 'linear',
            fill: 'forwards',
          }
        );
        anim.onfinish = cleanup;
        anim.oncancel = cleanup;
      } else {
        // Fallback for older WebViews without Web Animations API
        el.style.transition = `transform ${durationSec}s linear`;
        requestAnimationFrame(() => {
          el.style.transform = `translate3d(${-itemWidth - 24}px, 0, 0)`;
        });
        setTimeout(cleanup, durationSec * 1000 + 150);
      }
    }
  }

  /* =========================================================================
   * 7. Player Wrapper & Cross-Browser Fullscreen Controller
   * ========================================================================= */
  function findPrimaryVideo() {
    const videos = Array.from(document.querySelectorAll('video'));
    let best = null;
    let bestArea = 0;
    for (const v of videos) {
      const r = v.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea && r.width >= 180 && r.height >= 100) {
        bestArea = area;
        best = v;
      }
    }
    return best;
  }

  function findPlayerWrapper(video) {
    if (!video) return null;
    const vRect = video.getBoundingClientRect();
    let best = video.parentElement;
    let cur = video.parentElement;
    for (let i = 0; i < 6 && cur && cur !== document.body && cur !== document.documentElement; i++) {
      const r = cur.getBoundingClientRect();
      if (
        r.width >= vRect.width * 0.95 &&
        r.height >= vRect.height * 0.95 &&
        r.width <= vRect.width * 1.25 + 32 &&
        r.height <= vRect.height * 1.25 + 80
      ) {
        best = cur;
      }
      cur = cur.parentElement;
    }
    return best;
  }

  function getFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  /* =========================================================================
   * 8. Styles & Control UI
   * ========================================================================= */
  function injectStyles() {
    if (document.getElementById('mbd-styles')) return;
    const style = document.createElement('style');
    style.id = 'mbd-styles';
    style.textContent = `
      .mbd-wrapper-anchor {
        position: relative !important;
      }
      .mbd-wrapper-anchor:fullscreen,
      .mbd-wrapper-anchor:-webkit-full-screen {
        width: 100vw !important;
        height: 100vh !important;
        max-width: none !important;
        max-height: none !important;
        background: #000 !important;
        display: flex !important;
        align-items: center !important;
        justify-content: center !important;
      }
      .mbd-wrapper-anchor:fullscreen .mbd-video-chain,
      .mbd-wrapper-anchor:-webkit-full-screen .mbd-video-chain,
      .mbd-web-full .mbd-video-chain {
        width: 100% !important;
        height: 100% !important;
        max-width: none !important;
        max-height: none !important;
      }
      .mbd-wrapper-anchor:fullscreen video,
      .mbd-wrapper-anchor:-webkit-full-screen video,
      .mbd-web-full video {
        width: 100% !important;
        height: 100% !important;
        max-width: 100% !important;
        max-height: 100% !important;
        object-fit: contain !important;
      }
      .mbd-web-full {
        position: fixed !important;
        inset: 0 !important;
        width: 100vw !important;
        height: 100dvh !important;
        max-width: none !important;
        max-height: none !important;
        z-index: 2147483640 !important;
        background: #000 !important;
        margin: 0 !important;
        padding: 0 !important;
      }
      #mbd-stage {
        position: absolute;
        inset: 0;
        overflow: hidden;
        pointer-events: none;
        z-index: 2147483644;
        contain: layout style;
      }
      .mbd-item {
        position: absolute;
        left: 0;
        top: 0;
        white-space: nowrap;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
        font-weight: 700;
        line-height: 1.25;
        letter-spacing: 0.2px;
        text-shadow:
          1px 1px 2px rgba(0, 0, 0, 0.92),
          -1px -1px 2px rgba(0, 0, 0, 0.85),
          0 0 6px rgba(0, 0, 0, 0.75);
        will-change: transform;
        user-select: none;
        pointer-events: none;
      }
      .mbd-src-tag {
        display: inline-block;
        font-size: 0.65em;
        padding: 1px 4px;
        margin-right: 5px;
        border-radius: 4px;
        vertical-align: 0.1em;
        font-weight: 700;
        text-shadow: none;
      }
      .mbd-src-bili {
        background: rgba(251, 114, 153, 0.9);
        color: #fff;
      }
      .mbd-src-migu {
        background: rgba(14, 165, 233, 0.9);
        color: #fff;
      }
      #mbd-root {
        position: absolute;
        top: 12px;
        right: 12px;
        z-index: 2147483646;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: 13px;
        color: #f1f5f9;
        line-height: 1.45;
      }
      #mbd-root * {
        box-sizing: border-box;
      }
      #mbd-toolbar {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 6px;
        border-radius: 999px;
        background: rgba(15, 23, 42, 0.78);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        border: 1px solid rgba(148, 163, 184, 0.28);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
        transition: opacity 0.25s ease;
      }
      #mbd-root.mbd-idle #mbd-toolbar {
        opacity: 0.22;
      }
      #mbd-root:hover #mbd-toolbar,
      #mbd-root.mbd-open #mbd-toolbar {
        opacity: 1;
      }
      .mbd-pill-btn {
        appearance: none;
        border: none;
        background: transparent;
        color: #f8fafc;
        font-size: 12px;
        font-weight: 600;
        padding: 4px 9px;
        border-radius: 999px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        white-space: nowrap;
        transition: background 0.15s ease;
      }
      .mbd-pill-btn:hover {
        background: rgba(255, 255, 255, 0.14);
      }
      .mbd-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #94a3b8;
        display: inline-block;
      }
      .mbd-dot.connected { background: #22c55e; box-shadow: 0 0 6px #22c55e; }
      .mbd-dot.connecting, .mbd-dot.reconnecting { background: #f59e0b; }
      .mbd-dot.error { background: #ef4444; }
      #mbd-panel {
        display: none;
        margin-top: 8px;
        width: 316px;
        max-width: calc(100vw - 24px);
        max-height: min(76vh, 560px);
        overflow-y: auto;
        padding: 12px 14px;
        border-radius: 12px;
        background: rgba(15, 23, 42, 0.92);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        border: 1px solid rgba(148, 163, 184, 0.26);
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
      }
      #mbd-root.mbd-open #mbd-panel {
        display: block;
      }
      .mbd-sec {
        padding-bottom: 10px;
        margin-bottom: 10px;
        border-bottom: 1px solid rgba(148, 163, 184, 0.16);
      }
      .mbd-sec:last-child {
        border-bottom: none;
        margin-bottom: 0;
        padding-bottom: 0;
      }
      .mbd-sec-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-weight: 700;
        font-size: 13px;
        margin-bottom: 8px;
        color: #e2e8f0;
      }
      .mbd-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-bottom: 7px;
      }
      .mbd-row:last-child {
        margin-bottom: 0;
      }
      .mbd-input {
        flex: 1;
        min-width: 0;
        padding: 6px 9px;
        border-radius: 7px;
        border: 1px solid rgba(148, 163, 184, 0.35);
        background: rgba(30, 41, 59, 0.9);
        color: #fff;
        font-size: 12px;
        outline: none;
      }
      .mbd-input:focus {
        border-color: #38bdf8;
      }
      .mbd-btn {
        appearance: none;
        border: 1px solid rgba(148, 163, 184, 0.3);
        background: rgba(51, 65, 85, 0.85);
        color: #f8fafc;
        font-size: 12px;
        font-weight: 600;
        padding: 5px 10px;
        border-radius: 7px;
        cursor: pointer;
        white-space: nowrap;
      }
      .mbd-btn:hover {
        background: rgba(71, 85, 105, 0.95);
      }
      .mbd-btn-primary {
        background: #0284c7;
        border-color: #0284c7;
      }
      .mbd-btn-primary:hover {
        background: #0369a1;
      }
      .mbd-btn-danger {
        background: rgba(220, 38, 38, 0.85);
        border-color: rgba(220, 38, 38, 0.9);
      }
      .mbd-status {
        font-size: 11px;
        color: #94a3b8;
        word-break: break-all;
      }
      .mbd-range {
        width: 130px;
        accent-color: #38bdf8;
      }
      .mbd-val {
        min-width: 40px;
        text-align: right;
        font-variant-numeric: tabular-nums;
        color: #cbd5e1;
        font-size: 12px;
      }
      .mbd-check {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        font-size: 12px;
        color: #cbd5e1;
      }
      .mbd-toast {
        position: fixed;
        bottom: 28px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 2147483647;
        background: rgba(15, 23, 42, 0.92);
        color: #f8fafc;
        padding: 8px 14px;
        border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.3);
        font-size: 13px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
        pointer-events: none;
      }
      #mbd-picker-banner {
        position: fixed;
        top: 14px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 2147483647;
        background: #0284c7;
        color: #fff;
        padding: 9px 16px;
        border-radius: 999px;
        font-size: 13px;
        font-weight: 700;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
      }
      .mbd-picker-highlight {
        outline: 2px dashed #38bdf8 !important;
        outline-offset: -2px !important;
        background-color: rgba(56, 189, 248, 0.14) !important;
      }
    `;
    document.head.appendChild(style);
  }

  function showToast(text, durationMs = 2600) {
    const el = document.createElement('div');
    el.className = 'mbd-toast';
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), durationMs);
  }

  /* =========================================================================
   * 9. Main Application Controller
   * ========================================================================= */
  class App {
    constructor() {
      this.video = null;
      this.wrapper = null;
      this.webFullscreen = false;
      this.idleTimer = null;

      this.engine = new DanmakuEngine();
      this.biliClient = new BiliLiveClient({
        onDanmaku: (item) => {
          if (config.biliEnabled) this.engine.enqueue(item);
          this._updateStats();
        },
        onStatus: (state, msg) => this._updateBiliStatus(state, msg),
      });
      this.miguObserver = new MiguChatObserver({
        onDanmaku: (item) => {
          if (config.miguEnabled) this.engine.enqueue(item);
          this._updateStats();
        },
        onStatus: (state, msg) => this._updateMiguStatus(state, msg),
        getExcludeRoot: () => this.wrapper,
      });

      this.root = null;
      this.els = {};
    }

    init() {
      injectStyles();
      this._buildUI();
      this._bindGlobalEvents();
      this._watchVideo();

      if (config.miguEnabled) this.miguObserver.start();
      if (config.biliEnabled && config.biliRoomInput) {
        this.biliClient.connect(config.biliRoomInput);
      }
    }

    _buildUI() {
      const root = document.createElement('div');
      root.id = 'mbd-root';
      root.innerHTML = `
        <div id="mbd-toolbar">
          <button class="mbd-pill-btn" id="mbd-toggle-panel" title="打开/收起弹幕控制面板 (Alt+M)">
            <span class="mbd-dot" id="mbd-dot"></span>
            <span>弹幕</span>
          </button>
          <button class="mbd-pill-btn" id="mbd-btn-fs" title="带滚动弹幕真全屏 (Alt+F)">⛶ 弹幕全屏</button>
        </div>
        <div id="mbd-panel">
          <div class="mbd-sec">
            <div class="mbd-sec-head">
              <span>B 站直播间弹幕 <small style="opacity:0.55;font-weight:400">v1.0.9</small></span>
              <label class="mbd-check">
                <input type="checkbox" id="mbd-bili-en" /> 启用
              </label>
            </div>
            <div class="mbd-row">
              <input class="mbd-input" id="mbd-room-input" placeholder="输入 B 站房间号或直播间链接" />
              <button class="mbd-btn mbd-btn-primary" id="mbd-bili-conn">连接</button>
            </div>
            <div class="mbd-status" id="mbd-bili-status">未连接（直接输房间号，无需打开 B 站页面）</div>
          </div>

          <div class="mbd-sec">
            <div class="mbd-sec-head">
              <span>咪咕聊天室 → 滚动弹幕</span>
              <label class="mbd-check">
                <input type="checkbox" id="mbd-migu-en" /> 启用
              </label>
            </div>
            <div class="mbd-row">
              <button class="mbd-btn" id="mbd-pick-chat">🎯 点选聊天室</button>
              <label class="mbd-check">
                <input type="checkbox" id="mbd-migu-noise" /> 过滤进场/送礼
              </label>
            </div>
            <div class="mbd-status" id="mbd-migu-status">等待检测聊天室...</div>
          </div>

          <div class="mbd-sec">
            <div class="mbd-sec-head">
              <span>防剧透与样式</span>
              <label class="mbd-check">
                <input type="checkbox" id="mbd-master-en" /> 总开关
              </label>
            </div>
            <div class="mbd-row">
              <span>B站延迟(防剧透)</span>
              <input class="mbd-range" id="mbd-delay" type="range" min="0" max="30" step="0.5" />
              <span class="mbd-val" id="mbd-delay-val"></span>
            </div>
            <div class="mbd-row">
              <span>字号</span>
              <input class="mbd-range" id="mbd-size" type="range" min="16" max="40" step="1" />
              <span class="mbd-val" id="mbd-size-val"></span>
            </div>
            <div class="mbd-row">
              <span>透明度</span>
              <input class="mbd-range" id="mbd-opacity" type="range" min="0.3" max="1" step="0.05" />
              <span class="mbd-val" id="mbd-opacity-val"></span>
            </div>
            <div class="mbd-row">
              <span>滚动耗时</span>
              <input class="mbd-range" id="mbd-dur" type="range" min="5" max="16" step="0.5" />
              <span class="mbd-val" id="mbd-dur-val"></span>
            </div>
            <div class="mbd-row">
              <span>顶部显示区域</span>
              <input class="mbd-range" id="mbd-area" type="range" min="0.2" max="1" step="0.05" />
              <span class="mbd-val" id="mbd-area-val"></span>
            </div>
            <div class="mbd-row">
              <span>同屏上限</span>
              <input class="mbd-range" id="mbd-max" type="range" min="15" max="100" step="5" />
              <span class="mbd-val" id="mbd-max-val"></span>
            </div>
            <div class="mbd-row">
              <label class="mbd-check"><input type="checkbox" id="mbd-color" /> 保留彩色</label>
              <label class="mbd-check"><input type="checkbox" id="mbd-srctag" /> 显示来源标</label>
            </div>
          </div>

          <div class="mbd-sec">
            <div class="mbd-row">
              <button class="mbd-btn" id="mbd-btn-webfs">网页铺满 (Alt+W)</button>
              <button class="mbd-btn" id="mbd-btn-test">测试弹幕</button>
              <button class="mbd-btn" id="mbd-btn-clear">清屏</button>
            </div>
            <div class="mbd-status" id="mbd-stats">已接收：B站 0 ｜ 咪咕 0 ｜ 缓冲中 0</div>
          </div>
        </div>
      `;

      this.root = root;
      const q = (id) => root.querySelector(`#${id}`);
      this.els = {
        dot: q('mbd-dot'),
        togglePanel: q('mbd-toggle-panel'),
        btnFs: q('mbd-btn-fs'),
        biliEn: q('mbd-bili-en'),
        roomInput: q('mbd-room-input'),
        biliConn: q('mbd-bili-conn'),
        biliStatus: q('mbd-bili-status'),
        miguEn: q('mbd-migu-en'),
        pickChat: q('mbd-pick-chat'),
        miguNoise: q('mbd-migu-noise'),
        miguStatus: q('mbd-migu-status'),
        masterEn: q('mbd-master-en'),
        delay: q('mbd-delay'),
        delayVal: q('mbd-delay-val'),
        size: q('mbd-size'),
        sizeVal: q('mbd-size-val'),
        opacity: q('mbd-opacity'),
        opacityVal: q('mbd-opacity-val'),
        dur: q('mbd-dur'),
        durVal: q('mbd-dur-val'),
        area: q('mbd-area'),
        areaVal: q('mbd-area-val'),
        max: q('mbd-max'),
        maxVal: q('mbd-max-val'),
        color: q('mbd-color'),
        srcTag: q('mbd-srctag'),
        btnWebFs: q('mbd-btn-webfs'),
        btnTest: q('mbd-btn-test'),
        btnClear: q('mbd-btn-clear'),
        stats: q('mbd-stats'),
      };

      this._syncUIFromConfig();
      this._bindUIEvents();
      this._resetIdleTimer();
    }

    _syncUIFromConfig() {
      const e = this.els;
      e.masterEn.checked = config.enabled;
      e.biliEn.checked = config.biliEnabled;
      e.roomInput.value = config.biliRoomInput;
      e.miguEn.checked = config.miguEnabled;
      e.miguNoise.checked = config.miguFilterNoise;
      e.delay.value = String(config.biliDelaySec);
      e.delayVal.textContent = `${config.biliDelaySec}s`;
      e.size.value = String(config.fontSize);
      e.sizeVal.textContent = `${config.fontSize}px`;
      e.opacity.value = String(config.opacity);
      e.opacityVal.textContent = `${Math.round(config.opacity * 100)}%`;
      e.dur.value = String(config.durationSec);
      e.durVal.textContent = `${config.durationSec}s`;
      e.area.value = String(config.areaRatio);
      e.areaVal.textContent = `${Math.round(config.areaRatio * 100)}%`;
      e.max.value = String(config.maxOnScreen);
      e.maxVal.textContent = `${config.maxOnScreen}条`;
      e.color.checked = config.keepColor;
      e.srcTag.checked = config.showSourceTag;
    }

    _bindUIEvents() {
      const e = this.els;

      // Prevent clicks inside our control UI from toggling Migu video play/pause
      this.root.addEventListener('click', (ev) => ev.stopPropagation());
      this.root.addEventListener('dblclick', (ev) => ev.stopPropagation());

      e.togglePanel.addEventListener('click', () => {
        this.root.classList.toggle('mbd-open');
        this._resetIdleTimer();
      });

      e.btnFs.addEventListener('click', () => this.toggleFullscreen());
      e.btnWebFs.addEventListener('click', () => this.toggleWebFullscreen());

      e.biliConn.addEventListener('click', () => {
        if (this.biliClient.running) {
          this.biliClient.disconnect();
          e.biliConn.textContent = '连接';
          e.biliConn.className = 'mbd-btn mbd-btn-primary';
        } else {
          config.biliRoomInput = e.roomInput.value.trim();
          config.biliEnabled = true;
          e.biliEn.checked = true;
          saveConfig(config);
          this.biliClient.connect(config.biliRoomInput);
        }
      });

      e.roomInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          config.biliRoomInput = e.roomInput.value.trim();
          config.biliEnabled = true;
          e.biliEn.checked = true;
          saveConfig(config);
          this.biliClient.connect(config.biliRoomInput);
        }
      });

      e.biliEn.addEventListener('change', () => {
        config.biliEnabled = e.biliEn.checked;
        saveConfig(config);
        if (!config.biliEnabled) {
          this.engine.clearBuffer();
        } else if (!this.biliClient.running && config.biliRoomInput) {
          this.biliClient.connect(config.biliRoomInput);
        }
      });

      e.miguEn.addEventListener('change', () => {
        config.miguEnabled = e.miguEn.checked;
        saveConfig(config);
        if (config.miguEnabled) this.miguObserver.start();
        else this.miguObserver.stop();
      });

      e.miguNoise.addEventListener('change', () => {
        config.miguFilterNoise = e.miguNoise.checked;
        saveConfig(config);
      });

      e.pickChat.addEventListener('click', () => {
        if (getFullscreenElement()) {
          this.toggleFullscreen();
        }
        this.root.classList.remove('mbd-open');
        this.miguObserver.startPicker((sel) => {
          if (sel) showToast('已锁定咪咕聊天室，后续新消息将自动滚动显示');
        });
      });

      e.masterEn.addEventListener('change', () => {
        config.enabled = e.masterEn.checked;
        saveConfig(config);
        if (!config.enabled) {
          this.engine.clearScreen();
          this.engine.clearBuffer();
        }
      });

      const bindRange = (inputEl, valEl, key, fmt, onChange) => {
        inputEl.addEventListener('input', () => {
          config[key] = Number(inputEl.value);
          valEl.textContent = fmt(config[key]);
          saveConfig(config);
          if (onChange) onChange();
        });
      };

      bindRange(e.delay, e.delayVal, 'biliDelaySec', (v) => `${v}s`);
      bindRange(e.size, e.sizeVal, 'fontSize', (v) => `${v}px`, () => this.engine._syncTracks());
      bindRange(e.opacity, e.opacityVal, 'opacity', (v) => `${Math.round(v * 100)}%`);
      bindRange(e.dur, e.durVal, 'durationSec', (v) => `${v}s`);
      bindRange(e.area, e.areaVal, 'areaRatio', (v) => `${Math.round(v * 100)}%`, () =>
        this.engine._syncTracks()
      );
      bindRange(e.max, e.maxVal, 'maxOnScreen', (v) => `${v}条`);

      e.color.addEventListener('change', () => {
        config.keepColor = e.color.checked;
        saveConfig(config);
      });

      e.srcTag.addEventListener('change', () => {
        config.showSourceTag = e.srcTag.checked;
        saveConfig(config);
      });

      e.btnTest.addEventListener('click', () => {
        this.engine.enqueue({
          text: '⚽ 弹幕测试：球进了！！全屏从右到左丝滑滚动',
          color: '#38bdf8',
          source: 'bili',
          immediate: true,
        });
        this.engine.enqueue({
          text: '咪咕 × B站全屏滚动弹幕已就绪',
          color: '#fde047',
          source: 'migu',
          immediate: true,
        });
      });

      e.btnClear.addEventListener('click', () => {
        this.engine.clearScreen();
        this.engine.clearBuffer();
        this._updateStats();
      });
    }

    _bindGlobalEvents() {
      const onFsChange = () => this._syncMountTarget();
      document.addEventListener('fullscreenchange', onFsChange);
      document.addEventListener('webkitfullscreenchange', onFsChange);

      document.addEventListener('mousemove', () => this._resetIdleTimer(), { passive: true });

      document.addEventListener('keydown', (ev) => {
        const tag = (ev.target?.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA' || ev.target?.isContentEditable) return;
        if (!ev.altKey || ev.ctrlKey || ev.metaKey) return;

        const key = ev.key.toLowerCase();
        if (key === 'f') {
          ev.preventDefault();
          this.toggleFullscreen();
        } else if (key === 'w') {
          ev.preventDefault();
          this.toggleWebFullscreen();
        } else if (key === 'd') {
          ev.preventDefault();
          config.enabled = !config.enabled;
          this.els.masterEn.checked = config.enabled;
          saveConfig(config);
          if (!config.enabled) this.engine.clearScreen();
          showToast(config.enabled ? '弹幕已开启' : '弹幕已隐藏');
        } else if (key === 'm') {
          ev.preventDefault();
          this.root.classList.toggle('mbd-open');
          this._resetIdleTimer();
        }
      });

      setInterval(() => this._updateStats(), 1500);
    }

    _resetIdleTimer() {
      if (!this.root) return;
      this.root.classList.remove('mbd-idle');
      clearTimeout(this.idleTimer);
      this.idleTimer = setTimeout(() => {
        if (!this.root.classList.contains('mbd-open')) {
          this.root.classList.add('mbd-idle');
        }
      }, 3000);
    }

    _watchVideo() {
      const markVideoChain = (video, wrapper) => {
        document.querySelectorAll('.mbd-video-chain').forEach((el) => el.classList.remove('mbd-video-chain'));
        let cur = video.parentElement;
        while (cur && cur !== wrapper && cur !== document.body) {
          cur.classList.add('mbd-video-chain');
          cur = cur.parentElement;
        }
      };

      const check = () => {
        const v = findPrimaryVideo();
        if (!v) return;
        const wrap = findPlayerWrapper(v);
        if (!wrap) return;
        if (v !== this.video || wrap !== this.wrapper || !this.engine.stage.isConnected) {
          this.video = v;
          if (this.wrapper && this.wrapper !== wrap) {
            this.wrapper.classList.remove('mbd-wrapper-anchor', 'mbd-web-full');
          }
          this.wrapper = wrap;
          this.wrapper.classList.add('mbd-wrapper-anchor');
          markVideoChain(v, wrap);
          this._syncMountTarget();
        }
      };

      check();
      setInterval(check, 1500);
    }

    _syncMountTarget() {
      const fsEl = getFullscreenElement();
      if (fsEl) {
        if (fsEl.tagName === 'VIDEO') {
          // Bare <video> cannot contain overlay children
          showToast('检测到原生视频全屏，建议改用右上角「弹幕全屏」(Alt+F) 保留滚动弹幕', 3600);
          return;
        }
        fsEl.classList.add('mbd-wrapper-anchor');
        this.engine.mountTo(fsEl);
        if (this.root.parentElement !== fsEl) fsEl.appendChild(this.root);
        this.els.btnFs.textContent = '✕ 退出全屏';
      } else if (this.wrapper) {
        this.engine.mountTo(this.wrapper);
        if (this.root.parentElement !== this.wrapper) this.wrapper.appendChild(this.root);
        this.els.btnFs.textContent = this.webFullscreen ? '✕ 退出满屏' : '⛶ 弹幕全屏';
      }
    }

    async toggleFullscreen() {
      if (!this.wrapper) {
        showToast('未检测到播放中的视频画面');
        return;
      }

      const fsEl = getFullscreenElement();
      if (fsEl) {
        const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
        if (exitFn) {
          try {
            await exitFn.call(document);
          } catch {
            // ignore
          }
        }
        return;
      }

      if (this.webFullscreen) {
        this.toggleWebFullscreen();
        return;
      }

      const reqFn = this.wrapper.requestFullscreen || this.wrapper.webkitRequestFullscreen;
      if (typeof reqFn === 'function') {
        try {
          const res = reqFn.call(this.wrapper);
          if (res && typeof res.then === 'function') await res;
          setTimeout(() => this._syncMountTarget(), 120);
          return;
        } catch {
          // Fallback to CSS full viewport (e.g. iPhone Safari)
        }
      }

      this.toggleWebFullscreen();
    }

    toggleWebFullscreen() {
      if (!this.wrapper) {
        showToast('未检测到播放中的视频画面');
        return;
      }
      this.webFullscreen = !this.webFullscreen;
      this.wrapper.classList.toggle('mbd-web-full', this.webFullscreen);
      document.documentElement.style.overflow = this.webFullscreen ? 'hidden' : '';
      this.els.btnWebFs.textContent = this.webFullscreen ? '退出网页铺满' : '网页铺满 (Alt+W)';
      this.els.btnFs.textContent = this.webFullscreen ? '✕ 退出满屏' : '⛶ 弹幕全屏';
      setTimeout(() => this._syncMountTarget(), 80);
    }

    _updateBiliStatus(state, msg) {
      this.els.dot.className = `mbd-dot ${state}`;
      this.els.biliStatus.textContent = msg;
      if (this.biliClient.running) {
        this.els.biliConn.textContent = '断开';
        this.els.biliConn.className = 'mbd-btn mbd-btn-danger';
      } else {
        this.els.biliConn.textContent = '连接';
        this.els.biliConn.className = 'mbd-btn mbd-btn-primary';
      }
    }

    _updateMiguStatus(_state, msg) {
      this.els.miguStatus.textContent = msg;
    }

    _updateStats() {
      if (!this.els.stats) return;
      this.els.stats.textContent =
        `已接收：B站 ${this.biliClient.msgCount} ｜ 咪咕 ${this.miguObserver.msgCount} ｜ 缓冲中 ${this.engine.getBufferedCount()}`;
    }
  }

  // Install main-world hooks immediately at document-start before Migu opens WebSocket/Canvas
  installMainWorldCanvasHook();

  const startApp = () => {
    const app = new App();
    app.init();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startApp, { once: true });
  } else {
    startApp();
  }
})();
