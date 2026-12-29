import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';

export interface WatchRoomMember {
  clientId: string;
  name: string;
  emoji: string;
  color: string;
}

export interface WatchRoomMessage {
  id: string;
  senderName: string;
  senderEmoji: string;
  senderColor: string;
  text: string;
  time: string;
  isSystem?: boolean;
}

export interface WatchRoomState {
  roomId: string;
  roomName: string;
  hostClientId: string;
  hostName: string;
  mediaTitle: string;
  cover: string;
  sourceId: string;
  sourceName: string;
  vodId: string;
  routeIndex: number;
  episodeIndex: number;
  episodeTitle: string;
  playUrl: string;
  isPlaying: boolean;
  currentTime: number;
  lastSyncAt: number;
  createdAt: string;
  members: WatchRoomMember[];
  messages: WatchRoomMessage[];
}

interface ConnectedClient {
  ws: WebSocket;
  clientId: string;
  roomId: string;
  member: WatchRoomMember;
}

export class WatchTogetherHub {
  private rooms = new Map<string, WatchRoomState>();
  private clients = new Set<ConnectedClient>();

  public attach(server: http.Server): void {
    const wss = new WebSocketServer({ server, path: '/ws' });

    wss.on('connection', (ws) => {
      let currentClient: ConnectedClient | null = null;

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'join_room') {
            currentClient = this.handleJoin(ws, msg);
          } else if (currentClient) {
            this.handleRoomAction(currentClient, msg);
          }
        } catch {
          // ignore malformed ws frame
        }
      });

      ws.on('close', () => {
        if (currentClient) {
          this.handleLeave(currentClient);
          currentClient = null;
        }
      });
    });
  }

  public listPublicRooms(): Array<
    Omit<WatchRoomState, 'messages'> & { memberCount: number }
  > {
    const result: Array<Omit<WatchRoomState, 'messages'> & { memberCount: number }> = [];
    for (const room of this.rooms.values()) {
      const { messages: _m, ...rest } = room;
      result.push({
        ...rest,
        memberCount: room.members.length,
      });
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public createOrUpdateRoom(payload: {
    roomId?: string;
    roomName?: string;
    hostName: string;
    mediaTitle: string;
    cover: string;
    sourceId: string;
    sourceName: string;
    vodId: string;
    routeIndex: number;
    episodeIndex: number;
    episodeTitle: string;
    playUrl: string;
  }): WatchRoomState {
    const roomId =
      payload.roomId ||
      Math.random().toString(36).slice(2, 8).toUpperCase();

    const existing = this.rooms.get(roomId);
    if (existing) {
      Object.assign(existing, {
        mediaTitle: payload.mediaTitle,
        cover: payload.cover,
        sourceId: payload.sourceId,
        sourceName: payload.sourceName,
        vodId: payload.vodId,
        routeIndex: payload.routeIndex,
        episodeIndex: payload.episodeIndex,
        episodeTitle: payload.episodeTitle,
        playUrl: payload.playUrl,
        currentTime: 0,
        lastSyncAt: Date.now(),
      });
      this.broadcastToRoom(roomId, {
        type: 'room_state',
        room: existing,
      });
      return existing;
    }

    const room: WatchRoomState = {
      roomId,
      roomName: payload.roomName || `${payload.hostName} 的放映室`,
      hostClientId: '',
      hostName: payload.hostName,
      mediaTitle: payload.mediaTitle,
      cover: payload.cover,
      sourceId: payload.sourceId,
      sourceName: payload.sourceName,
      vodId: payload.vodId,
      routeIndex: payload.routeIndex,
      episodeIndex: payload.episodeIndex,
      episodeTitle: payload.episodeTitle,
      playUrl: payload.playUrl,
      isPlaying: true,
      currentTime: 0,
      lastSyncAt: Date.now(),
      createdAt: new Date().toISOString(),
      members: [],
      messages: [
        {
          id: `sys-${Date.now()}`,
          senderName: '系统',
          senderEmoji: '🎬',
          senderColor: '#0c8ee6',
          text: `放映室已创建，正在播放《${payload.mediaTitle}》${payload.episodeTitle}`,
          time: new Date().toLocaleTimeString('zh-CN', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          isSystem: true,
        },
      ],
    };

    this.rooms.set(roomId, room);
    return room;
  }

  public getRoom(roomId: string): WatchRoomState | undefined {
    return this.rooms.get(roomId);
  }

  private handleJoin(ws: WebSocket, msg: any): ConnectedClient | null {
    const roomId = String(msg.roomId || '').trim().toUpperCase();
    const room = this.rooms.get(roomId);
    if (!room) {
      ws.send(
        JSON.stringify({
          type: 'error',
          message: '放映室不存在或已结束',
        })
      );
      return null;
    }

    const clientId = `c-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    const member: WatchRoomMember = {
      clientId,
      name: String(msg.name || '好友').slice(0, 20),
      emoji: String(msg.emoji || '🍿'),
      color: String(msg.color || '#0c8ee6'),
    };

    if (!room.hostClientId) {
      room.hostClientId = clientId;
    }

    room.members.push(member);
    const client: ConnectedClient = { ws, clientId, roomId, member };
    this.clients.add(client);

    const joinMsg: WatchRoomMessage = {
      id: `sys-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`,
      senderName: '系统',
      senderEmoji: '✨',
      senderColor: '#10b981',
      text: `${member.emoji} ${member.name} 加入了放映室`,
      time: new Date().toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      isSystem: true,
    };
    room.messages.push(joinMsg);
    if (room.messages.length > 100) room.messages.shift();

    // Estimate latest timestamp if playing
    const effectiveTime = room.isPlaying
      ? room.currentTime + (Date.now() - room.lastSyncAt) / 1000
      : room.currentTime;

    ws.send(
      JSON.stringify({
        type: 'joined',
        clientId,
        room: {
          ...room,
          currentTime: effectiveTime,
        },
      })
    );

    this.broadcastToRoom(
      roomId,
      {
        type: 'members_updated',
        members: room.members,
        hostClientId: room.hostClientId,
        systemMessage: joinMsg,
      },
      clientId
    );

    return client;
  }

  private handleRoomAction(client: ConnectedClient, msg: any): void {
    const room = this.rooms.get(client.roomId);
    if (!room) return;

    if (msg.type === 'sync_playback') {
      room.isPlaying = Boolean(msg.isPlaying);
      if (typeof msg.currentTime === 'number' && !Number.isNaN(msg.currentTime)) {
        room.currentTime = msg.currentTime;
      }
      room.lastSyncAt = Date.now();

      this.broadcastToRoom(
        room.roomId,
        {
          type: 'playback_synced',
          actorName: client.member.name,
          isPlaying: room.isPlaying,
          currentTime: room.currentTime,
          action: msg.action || (room.isPlaying ? 'play' : 'pause'),
        },
        client.clientId
      );
    } else if (msg.type === 'change_episode') {
      room.sourceId = msg.sourceId ?? room.sourceId;
      room.sourceName = msg.sourceName ?? room.sourceName;
      room.vodId = msg.vodId ?? room.vodId;
      room.mediaTitle = msg.mediaTitle ?? room.mediaTitle;
      room.cover = msg.cover ?? room.cover;
      room.routeIndex = Number(msg.routeIndex ?? room.routeIndex);
      room.episodeIndex = Number(msg.episodeIndex ?? room.episodeIndex);
      room.episodeTitle = String(msg.episodeTitle ?? room.episodeTitle);
      room.playUrl = String(msg.playUrl ?? room.playUrl);
      room.currentTime = 0;
      room.isPlaying = true;
      room.lastSyncAt = Date.now();

      const sysMsg: WatchRoomMessage = {
        id: `sys-${Date.now()}`,
        senderName: '系统',
        senderEmoji: '📺',
        senderColor: '#0c8ee6',
        text: `${client.member.name} 切换到了《${room.mediaTitle}》${room.episodeTitle}`,
        time: new Date().toLocaleTimeString('zh-CN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        isSystem: true,
      };
      room.messages.push(sysMsg);

      this.broadcastToRoom(room.roomId, {
        type: 'room_state',
        room,
      });
    } else if (msg.type === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 300);
      if (!text) return;
      const chatMsg: WatchRoomMessage = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        senderName: client.member.name,
        senderEmoji: client.member.emoji,
        senderColor: client.member.color,
        text,
        time: new Date().toLocaleTimeString('zh-CN', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      };
      room.messages.push(chatMsg);
      if (room.messages.length > 100) room.messages.shift();

      this.broadcastToRoom(room.roomId, {
        type: 'chat_message',
        message: chatMsg,
        alsoDanmaku: Boolean(msg.alsoDanmaku),
        color: msg.danmakuColor || '#ffffff',
      });
    }
  }

  private handleLeave(client: ConnectedClient): void {
    this.clients.delete(client);
    const room = this.rooms.get(client.roomId);
    if (!room) return;

    room.members = room.members.filter((m) => m.clientId !== client.clientId);
    if (room.members.length === 0) {
      // Keep room alive for 10 minutes in case host refreshes page, then clean up
      setTimeout(() => {
        const check = this.rooms.get(client.roomId);
        if (check && check.members.length === 0) {
          this.rooms.delete(client.roomId);
        }
      }, 10 * 60 * 1000);
      return;
    }

    if (room.hostClientId === client.clientId) {
      room.hostClientId = room.members[0].clientId;
      room.hostName = room.members[0].name;
    }

    this.broadcastToRoom(room.roomId, {
      type: 'members_updated',
      members: room.members,
      hostClientId: room.hostClientId,
    });
  }

  private broadcastToRoom(
    roomId: string,
    payload: unknown,
    excludeClientId?: string
  ): void {
    const encoded = JSON.stringify(payload);
    for (const c of this.clients) {
      if (c.roomId === roomId && c.clientId !== excludeClientId) {
        if (c.ws.readyState === WebSocket.OPEN) {
          c.ws.send(encoded);
        }
      }
    }
  }
}
