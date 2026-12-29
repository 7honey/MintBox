import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import {
  Airplay,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Heart,
  Maximize,
  MessageSquare,
  PictureInPicture2,
  RefreshCw,
  Send,
  Share2,
  Shield,
  Smartphone,
  Sparkles,
  Tv,
  Users,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  api,
  getWebSocketUrl,
  isIosBrowser,
  proxyImageUrl,
  proxyStreamUrl,
  resolveOfflineUrl,
} from '../api';
import {
  DanmakuItem,
  DownloadTaskItem,
  StreamProbeCandidate,
  StreamProbeResult,
  UnifiedMediaItem,
  UserProfile,
  WatchHistoryItem,
} from '../../shared/types';
import {
  ChibiMascot,
  CuteNavIcon,
  formatSpeedBps,
  SpeedBadge,
} from '../components/CuteIcons';
import { DanmakuLayer } from '../components/DanmakuLayer';
import { CATEGORY_LABELS } from '../components/MediaCard';

export interface PlayerTarget {
  sourceId: string;
  vodId: string;
  initialRouteIndex?: number;
  initialEpisodeIndex?: number;
  initialTime?: number;
  joinRoomId?: string;
  offlineTask?: DownloadTaskItem;
}

interface PlayerViewProps {
  target: PlayerTarget;
  currentProfile: UserProfile;
  isFavorited: boolean;
  defaultProxyStream: boolean;
  savedHistory?: WatchHistoryItem;
  onBack: () => void;
  onToggleFavorite: (item: UnifiedMediaItem) => void;
  onHistoryUpdated: () => void;
  onGoDownloads?: () => void;
}

type VideoFilterPreset = 'none' | 'anime_sharpen' | 'cinema' | 'vivid';

const FILTER_LABELS: Record<VideoFilterPreset, string> = {
  none: '标准原画',
  anime_sharpen: '高清锐化增强',
  cinema: '影院暖调',
  vivid: '通透高对比',
};

const DANMAKU_COLORS = ['#ffffff', '#38bdf8', '#f472b6', '#facc15', '#4ade80', '#fb923c'];
const AUTO_PROBE_STORAGE_KEY = 'kazetv_auto_probe_fastest_v1';

function collectProbeCandidates(
  alts: UnifiedMediaItem[],
  epIndex: number
): StreamProbeCandidate[] {
  const candidates: StreamProbeCandidate[] = [];
  const seenUrls = new Set<string>();

  for (const alt of alts) {
    const routes = alt.routes || [];
    routes.forEach((rt, rIdx) => {
      if (!rt.episodes || rt.episodes.length === 0) return;
      const safeEpIdx = Math.min(Math.max(0, epIndex), rt.episodes.length - 1);
      const ep = rt.episodes[safeEpIdx];
      if (!ep?.url || !/^https?:\/\//i.test(ep.url)) return;
      // Prefer direct m3u8 / mp4 streams for reliable real-bandwidth speed testing
      const isDirect = !ep.needSniff || /\.(m3u8|mp4)(\?|$)/i.test(ep.url);
      if (!isDirect) return;
      if (seenUrls.has(ep.url)) return;
      seenUrls.add(ep.url);

      candidates.push({
        id: `${alt.sourceId}:${alt.vodId}::${rIdx}`,
        sourceId: alt.sourceId,
        sourceName: alt.sourceName,
        vodId: alt.vodId,
        routeIndex: rIdx,
        routeName: rt.name,
        url: ep.url,
      });
    });
  }
  return candidates.slice(0, 12);
}

export const PlayerView: React.FC<PlayerViewProps> = ({
  target,
  currentProfile,
  isFavorited,
  defaultProxyStream,
  savedHistory,
  onBack,
  onToggleFavorite,
  onHistoryUpdated,
  onGoDownloads,
}) => {
  const isOfflineMode = Boolean(target.offlineTask);
  const [loading, setLoading] = useState(!isOfflineMode);
  const [error, setError] = useState('');
  const [activeMedia, setActiveMedia] = useState<UnifiedMediaItem | null>(null);
  const [alternatives, setAlternatives] = useState<UnifiedMediaItem[]>([]);

  // Download UI states
  const [batchDownloadMode, setBatchDownloadMode] = useState(false);
  const [selectedDownloadEps, setSelectedDownloadEps] = useState<number[]>([]);
  const [downloadToast, setDownloadToast] = useState('');
  const [preparingDownload, setPreparingDownload] = useState(false);

  // Pre-play & Pre-download Multi-Route Speed Probe State
  const [autoProbeEnabled, setAutoProbeEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem(AUTO_PROBE_STORAGE_KEY);
    return saved !== '0';
  });
  const [probingStreams, setProbingStreams] = useState(false);
  const [probeCandidateCount, setProbeCandidateCount] = useState(0);
  const [probeResults, setProbeResults] = useState<
    Record<string, StreamProbeResult>
  >({});
  const [probeUpdatedAt, setProbeUpdatedAt] = useState(0);
  const [fastestNotice, setFastestNotice] = useState('');
  const skipProbeRef = useRef(false);

  const [routeIndex, setRouteIndex] = useState(target.initialRouteIndex ?? 0);
  const [episodeIndex, setEpisodeIndex] = useState(target.initialEpisodeIndex ?? 0);
  const [epRangeIdx, setEpRangeIdx] = useState(0);

  const [resolvedUrl, setResolvedUrl] = useState('');
  const [streamKind, setStreamKind] = useState<'hls' | 'mp4' | 'iframe'>('hls');
  const [resolvingStream, setResolvingStream] = useState(false);
  const [useProxy, setUseProxy] = useState(defaultProxyStream);
  const [verticalMode, setVerticalMode] = useState(false);
  const [filterPreset, setFilterPreset] = useState<VideoFilterPreset>('none');
  const [playbackRate, setPlaybackRate] = useState(1);

  // Playback state & Danmaku
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const pendingSeekRef = useRef<number>(target.initialTime || 0);
  const suppressSyncEmitRef = useRef<boolean>(false);

  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [danmakuEnabled, setDanmakuEnabled] = useState(true);
  const [danmakuList, setDanmakuList] = useState<DanmakuItem[]>([]);
  const [liveDanmakuQueue, setLiveDanmakuQueue] = useState<
    Array<{ id: string; text: string; color: string }>
  >([]);
  const [danmakuInput, setDanmakuInput] = useState('');
  const [danmakuColor, setDanmakuColor] = useState('#ffffff');

  // Friend Recommendation Modal
  const [showRecModal, setShowRecModal] = useState(false);
  const [recComment, setRecComment] = useState('');
  const [recRating, setRecRating] = useState(5);
  const [recSent, setRecSent] = useState(false);

  // Watch Together Room (好友一起看)
  const [roomId, setRoomId] = useState<string>(target.joinRoomId || '');
  const [roomMembers, setRoomMembers] = useState<any[]>([]);
  const [roomMessages, setRoomMessages] = useState<any[]>([]);
  const [roomChatInput, setRoomChatInput] = useState('');
  const [roomCopied, setRoomCopied] = useState(false);
  const [syncToast, setSyncToast] = useState('');
  const wsRef = useRef<WebSocket | null>(null);

  // Load Detail & Alternatives (or instant Offline Task playback without network!)
  useEffect(() => {
    if (target.offlineTask) {
      const t = target.offlineTask;
      const playUrl = resolveOfflineUrl(t.offlinePlayUrl);
      const offlineMedia: UnifiedMediaItem = {
        uid: `offline:${t.id}`,
        sourceId: t.sourceId || 'offline',
        sourceName: `本地离线缓存 (${t.sourceName || '本机'})`,
        engine: 'cms_vod',
        vodId: t.vodId || t.id,
        title: t.title,
        category: t.category || 'tv',
        cover: t.cover,
        remarks: '已缓存 · 无网可播',
        description: `正在播放本地离线缓存文件：${t.fileName || t.episodeTitle}`,
        routes: [
          {
            name: '本地离线缓存',
            episodes: [
              {
                title: t.episodeTitle,
                url: playUrl,
                needSniff: false,
              },
            ],
          },
        ],
      };
      setActiveMedia(offlineMedia);
      setAlternatives([offlineMedia]);
      setRouteIndex(0);
      setEpisodeIndex(0);
      setVerticalMode(t.category === 'short');
      setLoading(false);
      setError('');
      return;
    }

    let cancelled = false;
    skipProbeRef.current = false;
    setLoading(true);
    setError('');
    setProbeResults({});
    setProbeUpdatedAt(0);
    setFastestNotice('');

    api
      .detail(target.sourceId, target.vodId)
      .then(async (res) => {
        if (cancelled) return;
        let chosenMedia = res.detail;
        let chosenRouteIdx = target.initialRouteIndex ?? 0;
        let chosenEpIdx = target.initialEpisodeIndex ?? 0;

        if (
          target.initialEpisodeIndex === undefined &&
          savedHistory &&
          savedHistory.sourceId === res.detail.sourceId &&
          savedHistory.vodId === res.detail.vodId
        ) {
          chosenRouteIdx = savedHistory.routeIndex || 0;
          chosenEpIdx = savedHistory.episodeIndex || 0;
          pendingSeekRef.current = savedHistory.currentTime || 0;
        }

        setActiveMedia(chosenMedia);
        setAlternatives(res.alternatives);
        setRouteIndex(chosenRouteIdx);
        setEpisodeIndex(chosenEpIdx);
        setVerticalMode(res.detail.category === 'short');
        setLoading(false);

        // Pre-play automatic multi-source / multi-route speed probe
        const candidates = collectProbeCandidates(res.alternatives, chosenEpIdx);
        if (autoProbeEnabled && candidates.length > 1) {
          setProbeCandidateCount(candidates.length);
          setProbingStreams(true);
          try {
            const probeRes = await api.probeStreams(candidates, 2800);
            if (cancelled) return;
            const nextMap: Record<string, StreamProbeResult> = {};
            for (const item of probeRes.results || []) {
              nextMap[item.id] = item;
            }
            setProbeResults(nextMap);
            setProbeUpdatedAt(Date.now());

            if (!skipProbeRef.current && probeRes.fastest) {
              const best = probeRes.fastest;
              const bestAlt = res.alternatives.find(
                (a) => a.sourceId === best.sourceId && a.vodId === best.vodId
              );
              if (bestAlt) {
                const maxEp = Math.max(
                  0,
                  (bestAlt.routes?.[best.routeIndex]?.episodes.length || 1) - 1
                );
                setActiveMedia(bestAlt);
                setRouteIndex(best.routeIndex);
                setEpisodeIndex(Math.min(chosenEpIdx, maxEp));
                setFastestNotice(
                  `已自动优选最快不卡线路：${best.sourceName} · ${best.routeName} (${formatSpeedBps(
                    best.speedBps
                  )} / ${best.latencyMs}ms)`
                );
              }
            }
          } catch {
            // Fall back silently to default line
          } finally {
            if (!cancelled) setProbingStreams(false);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err?.message || '加载影片详情失败');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [target.sourceId, target.vodId, target.offlineTask?.id]);

  const currentRoutes = activeMedia?.routes || [];
  const currentRoute = currentRoutes[routeIndex] || currentRoutes[0];
  const currentEpisodes = currentRoute?.episodes || [];
  const currentEpisode = currentEpisodes[episodeIndex] || currentEpisodes[0];

  // Keep episode range page synced with current episode index (50 per tab)
  useEffect(() => {
    setEpRangeIdx(Math.floor(episodeIndex / 50));
  }, [episodeIndex, activeMedia?.uid, routeIndex]);

  // Resolve episode URL (direct m3u8/mp4 or Kazumi heuristic sniffer)
  useEffect(() => {
    if (!currentEpisode) {
      setResolvedUrl('');
      return;
    }
    let cancelled = false;
    setUseProxy(defaultProxyStream);

    const rawUrl = currentEpisode.url;
    if (!currentEpisode.needSniff) {
      setResolvedUrl(rawUrl);
      setStreamKind(/\.mp4(\?|$)/i.test(rawUrl) ? 'mp4' : 'hls');
      return;
    }

    setResolvingStream(true);
    api
      .sniff(rawUrl)
      .then((res) => {
        if (cancelled) return;
        setResolvedUrl(res.streamUrl);
        setStreamKind(res.type);
      })
      .catch(() => {
        if (cancelled) return;
        setResolvedUrl(rawUrl);
        setStreamKind('iframe');
      })
      .finally(() => {
        if (!cancelled) setResolvingStream(false);
      });

    return () => {
      cancelled = true;
    };
  }, [currentEpisode?.url, defaultProxyStream]);

  // Load Danmaku for current media + episode
  const mediaKey = useMemo(() => {
    if (!activeMedia) return '';
    return activeMedia.title.trim().toLowerCase();
  }, [activeMedia?.title]);

  useEffect(() => {
    if (!mediaKey) return;
    api
      .getDanmaku(mediaKey, episodeIndex)
      .then((res) => setDanmakuList(res.danmaku))
      .catch(() => {});
  }, [mediaKey, episodeIndex]);

  // Attach HLS.js / Native Video Player (waits briefly if pre-play speed probe is selecting fastest route)
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !resolvedUrl || streamKind === 'iframe' || probingStreams) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const finalPlayUrl =
      !isOfflineMode && useProxy ? proxyStreamUrl(resolvedUrl) : resolvedUrl;

    const handleLoadedMetadata = () => {
      if (pendingSeekRef.current > 2 && video.duration > pendingSeekRef.current) {
        video.currentTime = pendingSeekRef.current;
        pendingSeekRef.current = 0;
      }
      video.playbackRate = playbackRate;
      video.play().catch(() => {});
    };

    if (streamKind === 'hls' && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        maxBufferLength: 30,
      });
      hlsRef.current = hls;
      hls.loadSource(finalPlayUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        handleLoadedMetadata();
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          if (!useProxy && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            // Auto-fallback to KazeTV built-in anti-CORS stream proxy!
            pendingSeekRef.current = video.currentTime || pendingSeekRef.current;
            setUseProxy(true);
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            hls.recoverMediaError();
          }
        }
      });
    } else {
      // Native HLS playback (iOS Safari / iPadOS / iOS WKWebView) or direct MP4
      const handleNativeError = () => {
        if (!isOfflineMode && !useProxy) {
          pendingSeekRef.current = video.currentTime || pendingSeekRef.current;
          setUseProxy(true);
        }
      };
      video.src = finalPlayUrl;
      video.load();
      video.addEventListener('loadedmetadata', handleLoadedMetadata, {
        once: true,
      });
      video.addEventListener('error', handleNativeError, { once: true });
      return () => {
        video.removeEventListener('error', handleNativeError);
      };
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [resolvedUrl, streamKind, useProxy, probingStreams]);

  // Update playbackRate dynamically
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  // Save watch history periodically
  useEffect(() => {
    if (!activeMedia || !currentEpisode) return;
    const timer = setInterval(() => {
      const v = videoRef.current;
      if (!v || v.paused || v.currentTime < 2) return;
      api
        .saveHistory({
          key: activeMedia.title,
          profileId: currentProfile.id,
          title: activeMedia.title,
          cover: activeMedia.cover,
          category: activeMedia.category,
          sourceId: activeMedia.sourceId,
          sourceName: activeMedia.sourceName,
          vodId: activeMedia.vodId,
          routeIndex,
          episodeIndex,
          episodeTitle: currentEpisode.title,
          currentTime: Math.floor(v.currentTime),
          duration: Math.floor(v.duration || 0),
        })
        .then(() => onHistoryUpdated())
        .catch(() => {});
    }, 6000);

    return () => clearInterval(timer);
  }, [activeMedia, currentEpisode, routeIndex, episodeIndex, currentProfile.id]);

  // Watch Together WebSocket Connection
  useEffect(() => {
    if (!roomId) return;

    const ws = new WebSocket(getWebSocketUrl());
    wsRef.current = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'join_room',
          roomId,
          name: currentProfile.name,
          emoji: currentProfile.emoji,
          color: currentProfile.avatarColor,
        })
      );
    };

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'joined' && msg.room) {
          setRoomMembers(msg.room.members || []);
          setRoomMessages(msg.room.messages || []);
          if (msg.room.currentTime > 2 && videoRef.current) {
            suppressSyncEmitRef.current = true;
            videoRef.current.currentTime = msg.room.currentTime;
            setTimeout(() => {
              suppressSyncEmitRef.current = false;
            }, 600);
          }
        } else if (msg.type === 'members_updated') {
          setRoomMembers(msg.members || []);
          if (msg.systemMessage) {
            setRoomMessages((prev) => [...prev.slice(-80), msg.systemMessage]);
          }
        } else if (msg.type === 'playback_synced') {
          const v = videoRef.current;
          if (v) {
            suppressSyncEmitRef.current = true;
            if (Math.abs(v.currentTime - msg.currentTime) > 1.8) {
              v.currentTime = msg.currentTime;
            }
            if (msg.isPlaying && v.paused) {
              v.play().catch(() => {});
            } else if (!msg.isPlaying && !v.paused) {
              v.pause();
            }
            setSyncToast(
              `${msg.actorName} ${msg.isPlaying ? '继续播放' : '暂停了画面'}`
            );
            setTimeout(() => setSyncToast(''), 2200);
            setTimeout(() => {
              suppressSyncEmitRef.current = false;
            }, 600);
          }
        } else if (msg.type === 'room_state' && msg.room) {
          setRoomMembers(msg.room.members || []);
          setRoomMessages(msg.room.messages || []);
          if (
            activeMedia &&
            msg.room.sourceId === activeMedia.sourceId &&
            msg.room.vodId === activeMedia.vodId
          ) {
            setRouteIndex(msg.room.routeIndex || 0);
            setEpisodeIndex(msg.room.episodeIndex || 0);
          }
        } else if (msg.type === 'chat_message' && msg.message) {
          setRoomMessages((prev) => [...prev.slice(-80), msg.message]);
          if (msg.alsoDanmaku) {
            setLiveDanmakuQueue((prev) => [
              ...prev.slice(-20),
              {
                id: msg.message.id,
                text: `${msg.message.senderName}: ${msg.message.text}`,
                color: msg.color || '#38bdf8',
              },
            ]);
          }
        }
      } catch {
        // ignore
      }
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [roomId, currentProfile.id]);

  const emitRoomPlayback = (playing: boolean, action: string) => {
    if (!roomId || suppressSyncEmitRef.current) return;
    const ws = wsRef.current;
    const v = videoRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && v) {
      ws.send(
        JSON.stringify({
          type: 'sync_playback',
          isPlaying: playing,
          currentTime: v.currentTime,
          action,
        })
      );
    }
  };

  // Switch Source (Kazumi 1-Click Source Switch preserving episode & timestamp!)
  const handleSwitchSource = async (alt: UnifiedMediaItem) => {
    if (!activeMedia || alt.uid === activeMedia.uid) return;
    const currentTimestamp = videoRef.current?.currentTime || 0;
    pendingSeekRef.current = currentTimestamp;

    if (alt.routes && alt.routes.length > 0) {
      setActiveMedia(alt);
      setRouteIndex(0);
      const maxEp = alt.routes[0].episodes.length - 1;
      setEpisodeIndex(Math.min(episodeIndex, Math.max(0, maxEp)));
    } else {
      setLoading(true);
      try {
        const full = await api.detail(alt.sourceId, alt.vodId);
        setActiveMedia(full.detail);
        setRouteIndex(0);
        const maxEp = (full.detail.routes?.[0]?.episodes.length || 1) - 1;
        setEpisodeIndex(Math.min(episodeIndex, Math.max(0, maxEp)));
      } finally {
        setLoading(false);
      }
    }
  };

  const handleSelectEpisode = (newEpIdx: number) => {
    pendingSeekRef.current = 0;
    setEpisodeIndex(newEpIdx);
    const nextEp = currentEpisodes[newEpIdx];
    if (roomId && wsRef.current?.readyState === WebSocket.OPEN && activeMedia && nextEp) {
      wsRef.current.send(
        JSON.stringify({
          type: 'change_episode',
          sourceId: activeMedia.sourceId,
          sourceName: activeMedia.sourceName,
          vodId: activeMedia.vodId,
          mediaTitle: activeMedia.title,
          cover: activeMedia.cover,
          routeIndex,
          episodeIndex: newEpIdx,
          episodeTitle: nextEp.title,
          playUrl: nextEp.url,
        })
      );
    }
  };

  const handleSendDanmaku = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = danmakuInput.trim();
    if (!text || !mediaKey) return;
    setDanmakuInput('');

    const timeSec = videoRef.current?.currentTime || 0;
    const tempId = `local-${Date.now()}`;
    setLiveDanmakuQueue((prev) => [
      ...prev.slice(-20),
      { id: tempId, text, color: danmakuColor },
    ]);

    try {
      const saved = await api.sendDanmaku({
        mediaKey,
        episodeIndex,
        timeSec,
        text,
        color: danmakuColor,
        mode: 'scroll',
        authorName: currentProfile.name,
      });
      setDanmakuList((prev) => [...prev, saved.item]);

      // Also sync to Watch-Together room if active
      if (roomId && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'chat',
            text,
            alsoDanmaku: true,
            danmakuColor,
          })
        );
      }
    } catch {
      // ignore
    }
  };

  // Re-probe all sources/routes on demand and auto-switch to fastest non-stuttering line
  const handleManualReprobe = async () => {
    if (isOfflineMode || alternatives.length === 0) return;
    const candidates = collectProbeCandidates(alternatives, episodeIndex);
    if (candidates.length === 0) {
      setFastestNotice('当前暂无可测速的直连线路');
      return;
    }
    skipProbeRef.current = false;
    setProbeCandidateCount(candidates.length);
    setProbingStreams(true);
    try {
      const probeRes = await api.probeStreams(candidates, 2800);
      const nextMap: Record<string, StreamProbeResult> = {};
      for (const item of probeRes.results || []) {
        nextMap[item.id] = item;
      }
      setProbeResults(nextMap);
      setProbeUpdatedAt(Date.now());

      if (!skipProbeRef.current && probeRes.fastest) {
        const best = probeRes.fastest;
        const bestAlt = alternatives.find(
          (a) => a.sourceId === best.sourceId && a.vodId === best.vodId
        );
        if (bestAlt) {
          pendingSeekRef.current = videoRef.current?.currentTime || pendingSeekRef.current;
          const maxEp = Math.max(
            0,
            (bestAlt.routes?.[best.routeIndex]?.episodes.length || 1) - 1
          );
          setActiveMedia(bestAlt);
          setRouteIndex(best.routeIndex);
          setEpisodeIndex(Math.min(episodeIndex, maxEp));
          setFastestNotice(
            `测速完成，已切换最快线路：${best.sourceName} · ${best.routeName} (${formatSpeedBps(
              best.speedBps
            )} / ${best.latencyMs}ms)`
          );
        }
      } else if (!probeRes.fastest) {
        setFastestNotice('当前所有候选线路测速较慢，请手动尝试切换源');
      }
    } catch {
      setFastestNotice('线路测速失败，已保留当前播放线路');
    } finally {
      setProbingStreams(false);
    }
  };

  // Pre-download auto speed test: pick the fastest high-bandwidth route covering requested episodes!
  const handleEnqueueDownloadEpisodes = async (indices: number[]) => {
    if (!activeMedia || indices.length === 0) return;

    let downloadMedia = activeMedia;
    let downloadRouteIdx = routeIndex;
    let fastestDownloadLabel = '';

    // Automatically test & select the fastest route before downloading
    if (!isOfflineMode && alternatives.length > 0) {
      setPreparingDownload(true);
      setDownloadToast('少女正在测速挑选最快的下载线路...');
      try {
        const maxNeededEp = Math.max(...indices);
        let probeList = Object.values(probeResults);
        const isStale = Date.now() - probeUpdatedAt > 3 * 60 * 1000;

        if (probeList.length === 0 || isStale) {
          const candidates = collectProbeCandidates(alternatives, indices[0]);
          if (candidates.length > 0) {
            const probeRes = await api.probeStreams(candidates, 2800);
            const nextMap: Record<string, StreamProbeResult> = {};
            for (const item of probeRes.results || []) {
              nextMap[item.id] = item;
            }
            setProbeResults(nextMap);
            setProbeUpdatedAt(Date.now());
            probeList = probeRes.results || [];
          }
        }

        // Rank by actual download bandwidth (speedBps) for fastest offline download!
        const rankedPlayable = probeList
          .filter((r) => r.ok && r.speedBps > 0)
          .sort((a, b) => b.speedBps - a.speedBps);

        for (const cand of rankedPlayable) {
          const matchedAlt = alternatives.find(
            (a) => a.sourceId === cand.sourceId && a.vodId === cand.vodId
          );
          const matchedRoute = matchedAlt?.routes?.[cand.routeIndex];
          if (matchedAlt && matchedRoute && matchedRoute.episodes.length > maxNeededEp) {
            downloadMedia = matchedAlt;
            downloadRouteIdx = cand.routeIndex;
            fastestDownloadLabel = `${cand.sourceName} · ${formatSpeedBps(cand.speedBps)}`;
            break;
          }
        }
      } catch {
        // fallback to current active media & route
      } finally {
        setPreparingDownload(false);
      }
    }

    const chosenEpisodes =
      downloadMedia.routes?.[downloadRouteIdx]?.episodes || currentEpisodes;

    const payloadItems = indices
      .map((idx) => {
        const ep = chosenEpisodes[idx];
        if (!ep) return null;
        const isSameCurrent =
          downloadMedia.sourceId === activeMedia.sourceId &&
          downloadMedia.vodId === activeMedia.vodId &&
          downloadRouteIdx === routeIndex &&
          idx === episodeIndex;
        return {
          title: downloadMedia.title,
          episodeTitle: ep.title,
          cover: downloadMedia.cover,
          category: downloadMedia.category,
          sourceId: downloadMedia.sourceId,
          sourceName: downloadMedia.sourceName,
          vodId: downloadMedia.vodId,
          routeIndex: downloadRouteIdx,
          episodeIndex: idx,
          sourceUrl: isSameCurrent && resolvedUrl ? resolvedUrl : ep.url,
        };
      })
      .filter(Boolean);

    if (payloadItems.length === 0) return;
    try {
      await api.enqueueDownloads(payloadItems);
      setDownloadToast(
        fastestDownloadLabel
          ? `⚡ 已自动优选最快线路【${fastestDownloadLabel}】，加入 ${payloadItems.length} 集至「离线下载」队列 ✓`
          : `已加入 ${payloadItems.length} 集至「离线下载」队列 ✓`
      );
      setBatchDownloadMode(false);
      setSelectedDownloadEps([]);
      window.setTimeout(() => setDownloadToast(''), 4200);
    } catch (err: any) {
      setDownloadToast(err?.message || '添加下载任务失败');
      window.setTimeout(() => setDownloadToast(''), 3200);
    }
  };

  const handleStartWatchTogether = async () => {
    if (!activeMedia || !currentEpisode) return;
    try {
      const res = await api.createRoom({
        hostName: currentProfile.name,
        mediaTitle: activeMedia.title,
        cover: activeMedia.cover,
        sourceId: activeMedia.sourceId,
        sourceName: activeMedia.sourceName,
        vodId: activeMedia.vodId,
        routeIndex,
        episodeIndex,
        episodeTitle: currentEpisode.title,
        playUrl: resolvedUrl || currentEpisode.url,
      });
      setRoomId(res.room.roomId);
    } catch (err: any) {
      window.alert(
        err?.message ||
          '创建放映室失败，请检查是否已连接共享服务器'
      );
    }
  };

  const handleSendRoomChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = roomChatInput.trim();
    if (!text || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN)
      return;
    wsRef.current.send(
      JSON.stringify({
        type: 'chat',
        text,
        alsoDanmaku: true,
        danmakuColor: '#38bdf8',
      })
    );
    setRoomChatInput('');
  };

  const handleRecommendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMedia || !recComment.trim()) return;
    await api.addRecommendation({
      profileId: currentProfile.id,
      authorName: currentProfile.name,
      authorEmoji: currentProfile.emoji,
      authorColor: currentProfile.avatarColor,
      title: activeMedia.title,
      cover: activeMedia.cover,
      category: activeMedia.category,
      sourceId: activeMedia.sourceId,
      sourceName: activeMedia.sourceName,
      vodId: activeMedia.vodId,
      rating: recRating,
      comment: recComment.trim(),
    });
    setRecSent(true);
    setTimeout(() => {
      setShowRecModal(false);
      setRecSent(false);
      setRecComment('');
    }, 1000);
  };

  const videoFilterStyle = useMemo<React.CSSProperties>(() => {
    if (filterPreset === 'anime_sharpen') {
      return { filter: 'url(#kaze-sharpen) contrast(1.04) saturate(1.08)' };
    }
    if (filterPreset === 'cinema') {
      return { filter: 'contrast(1.06) saturate(1.12) sepia(0.08)' };
    }
    if (filterPreset === 'vivid') {
      return { filter: 'contrast(1.1) saturate(1.18) brightness(1.03)' };
    }
    return {};
  }, [filterPreset]);

  // Episode pagination chunks of 50 so 100-episode short dramas stay tidy
  const epChunks = useMemo(() => {
    const chunks: Array<{ label: string; start: number; end: number }> = [];
    for (let i = 0; i < currentEpisodes.length; i += 50) {
      const end = Math.min(currentEpisodes.length, i + 50);
      chunks.push({ label: `${i + 1}-${end}`, start: i, end });
    }
    return chunks;
  }, [currentEpisodes.length]);

  if (loading && !activeMedia) {
    return (
      <div className="py-20 flex flex-col items-center justify-center text-slate-500">
        <ChibiMascot
          variant="search"
          floating
          className="w-24 h-24 mb-2 drop-shadow-sm"
        />
        <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 dark:text-brand-300">
          <RefreshCw className="w-4 h-4 animate-spin text-brand-500" />
          <span>少女正在努力搜寻全网片源与选集...</span>
        </div>
      </div>
    );
  }

  if (error || !activeMedia) {
    return (
      <div className="py-16 text-center">
        <p className="text-rose-500 mb-4">{error || '未能加载该视频'}</p>
        <button
          onClick={onBack}
          className="px-4 py-2 rounded-lg bg-slate-200 dark:bg-slate-800 text-sm font-medium"
        >
          返回上一页
        </button>
      </div>
    );
  }

  const visibleEpisodes =
    epChunks.length > 1
      ? currentEpisodes.slice(
          epChunks[epRangeIdx]?.start || 0,
          epChunks[epRangeIdx]?.end || 50
        )
      : currentEpisodes;
  const epOffset = epChunks[epRangeIdx]?.start || 0;

  return (
    <div className="space-y-5 pb-12">
      {/* Hidden SVG Convolution Filter for Video Sharpening */}
      <svg className="hidden" width="0" height="0">
        <defs>
          <filter id="kaze-sharpen">
            <feConvolveMatrix
              order="3"
              preserveAlpha="true"
              kernelMatrix="0 -0.45 0 -0.45 2.8 -0.45 0 -0.45 0"
            />
          </filter>
        </defs>
      </svg>

      {/* Top Navigation & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] text-sm font-medium hover:bg-brand-50 dark:hover:bg-slate-800 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            返回
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base md:text-lg font-bold truncate">
                {activeMedia.title}
              </h1>
              {currentEpisode && (
                <span className="text-xs px-2 py-0.5 rounded-md bg-brand-50 dark:bg-brand-900/40 text-brand-700 dark:text-brand-300 font-semibold shrink-0">
                  {currentEpisode.title}
                </span>
              )}
              {isOfflineMode && (
                <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-brand-600 text-white font-semibold shrink-0">
                  <WifiOff className="w-3 h-3" />
                  离线播放中
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Quick Social, Download & Favorite Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {!isOfflineMode && (
            <button
              type="button"
              disabled={preparingDownload}
              onClick={() => handleEnqueueDownloadEpisodes([episodeIndex])}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-brand-50 dark:bg-brand-900/30 border border-brand-200 dark:border-brand-800 text-brand-700 dark:text-brand-300 hover:bg-brand-100 disabled:opacity-60 transition-colors"
              title="下载前自动测速并优选最快带宽线路"
            >
              {preparingDownload ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {preparingDownload ? '优选最快线路...' : '极速下载本集'}
            </button>
          )}

          {!isOfflineMode && (
            <button
              type="button"
              onClick={() => onToggleFavorite(activeMedia)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                isFavorited
                  ? 'bg-rose-50 dark:bg-rose-500/15 border-rose-300 dark:border-rose-500/40 text-rose-600 dark:text-rose-400'
                  : 'bg-white dark:bg-[#111c16] border-[#dcefe4] dark:border-[#1f3328] text-slate-700 dark:text-slate-200 hover:border-rose-400'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isFavorited ? 'fill-current' : ''}`} />
              {isFavorited ? '已追剧' : '加入追剧'}
            </button>
          )}

          {!isOfflineMode && (
            <button
              type="button"
              onClick={() => setShowRecModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] hover:border-brand-400 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5 text-amber-500" />
              安利给朋友
            </button>
          )}

          {!isOfflineMode &&
            (!roomId ? (
              <button
                type="button"
                onClick={handleStartWatchTogether}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-brand-500 hover:bg-brand-600 text-white shadow-sm transition-colors"
              >
                <Users className="w-3.5 h-3.5" />
                好友一起看
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(roomId);
                  setRoomCopied(true);
                  setTimeout(() => setRoomCopied(false), 1800);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-brand-700 text-white shadow-sm"
              >
                {roomCopied ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                放映室码: {roomId} ({roomMembers.length}人在线)
              </button>
            ))}
        </div>
      </div>

      {fastestNotice && !probingStreams && (
        <div className="px-3.5 py-2 rounded-2xl bg-[#eefaf3] dark:bg-brand-950/35 border border-[#cdebd9] dark:border-brand-800/60 flex flex-wrap items-center justify-between gap-2 text-xs text-brand-700 dark:text-brand-200">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Zap className="w-3.5 h-3.5 text-brand-500 shrink-0" />
            {fastestNotice}
          </span>
          <button
            type="button"
            onClick={handleManualReprobe}
            className="text-[11px] font-semibold px-2.5 py-0.5 rounded-lg bg-white dark:bg-[#14231b] border border-brand-200/80 hover:bg-brand-50 transition-colors"
          >
            重新测速
          </button>
        </div>
      )}

      {downloadToast && (
        <div className="px-4 py-2.5 rounded-xl bg-brand-50 dark:bg-brand-900/35 border border-brand-200 dark:border-brand-800 flex items-center justify-between gap-2 text-xs text-brand-800 dark:text-brand-200 font-medium">
          <span>{downloadToast}</span>
          {onGoDownloads && (
            <button
              type="button"
              onClick={onGoDownloads}
              className="px-2.5 py-1 rounded-lg bg-brand-600 text-white font-semibold shrink-0"
            >
              查看下载进度
            </button>
          )}
        </div>
      )}

      {/* Main Theater Grid: Left Video + Danmaku Bar | Right Multi-Source & Episodes / Room Chat */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Video Column */}
        <div className="lg:col-span-8 space-y-3">
          <div
            className={`relative w-full rounded-2xl overflow-hidden bg-black shadow-xl ring-1 ring-white/10 flex items-center justify-center ${
              verticalMode
                ? 'aspect-[9/14] max-h-[76vh] mx-auto max-w-[420px]'
                : 'aspect-video'
            }`}
          >
            {probingStreams ? (
              <div className="w-full h-full bg-gradient-to-br from-[#0e1b14] via-[#13261c] to-[#0e1b14] text-slate-200 flex flex-col items-center justify-center gap-3 px-6 text-center">
                <ChibiMascot
                  variant="search"
                  floating
                  className="w-24 h-24 drop-shadow-lg"
                />
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-sm font-bold text-brand-200">
                    <Zap className="w-4 h-4 text-brand-300 animate-pulse" />
                    <span>
                      正在并发测速，挑选最流畅不卡的线路 ({probeCandidateCount} 条候选)
                    </span>
                  </div>
                  <p className="text-xs text-slate-400">
                    正在实测各源响应延迟与首分片下载带宽，约 1~2 秒完成...
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    skipProbeRef.current = true;
                    setProbingStreams(false);
                  }}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-brand-100 border border-white/15 transition-colors"
                >
                  跳过测速立即播放
                </button>
              </div>
            ) : resolvingStream ? (
              <div className="text-slate-300 text-sm flex flex-col items-center gap-2">
                <ChibiMascot variant="welcome" floating className="w-20 h-20" />
                <span className="inline-flex items-center gap-1.5">
                  <RefreshCw className="w-4 h-4 animate-spin text-brand-300" />
                  正在解析视频直链...
                </span>
              </div>
            ) : streamKind === 'iframe' && resolvedUrl ? (
              <iframe
                src={resolvedUrl}
                title={activeMedia.title}
                className="w-full h-full border-0"
                allowFullScreen
              />
            ) : (
              <video
                ref={videoRef}
                controls
                playsInline
                {...({
                  'webkit-playsinline': 'true',
                  'x-webkit-airplay': 'allow',
                } as any)}
                style={videoFilterStyle}
                className="w-full h-full object-contain bg-black"
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onPlay={() => {
                  setIsPlaying(true);
                  emitRoomPlayback(true, 'play');
                }}
                onPause={() => {
                  setIsPlaying(false);
                  emitRoomPlayback(false, 'pause');
                }}
                onSeeked={() => {
                  if (videoRef.current) {
                    emitRoomPlayback(!videoRef.current.paused, 'seek');
                  }
                }}
                onEnded={() => {
                  // Auto play next episode!
                  if (episodeIndex + 1 < currentEpisodes.length) {
                    handleSelectEpisode(episodeIndex + 1);
                  }
                }}
              />
            )}

            {/* Floating Danmaku Overlay */}
            <DanmakuLayer
              items={danmakuList}
              currentTime={currentTime}
              isPlaying={isPlaying}
              enabled={danmakuEnabled}
              liveQueue={liveDanmakuQueue}
            />

            {/* Watch-Together Sync Notification Pill */}
            {syncToast && (
              <div className="absolute top-3 left-3 z-20 px-3 py-1 rounded-full bg-black/70 backdrop-blur-md text-xs text-emerald-300 border border-emerald-500/30">
                {syncToast}
              </div>
            )}
          </div>

          {/* Player Control & Danmaku Bar */}
          <div className="p-3 rounded-xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] flex flex-wrap items-center justify-between gap-3">
            {/* Danmaku Input Form */}
            <form
              onSubmit={handleSendDanmaku}
              className="flex items-center gap-2 flex-1 min-w-[240px]"
            >
              <button
                type="button"
                onClick={() => setDanmakuEnabled((v) => !v)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  danmakuEnabled
                    ? 'bg-brand-500 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                }`}
                title="开关弹幕"
              >
                弹
              </button>

              <div className="hidden sm:flex items-center gap-1">
                {DANMAKU_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setDanmakuColor(c)}
                    className={`w-4 h-4 rounded-full border ${
                      danmakuColor === c
                        ? 'scale-125 ring-2 ring-brand-500 border-white'
                        : 'border-black/20 opacity-75'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>

              <input
                type="text"
                value={danmakuInput}
                onChange={(e) => setDanmakuInput(e.target.value)}
                placeholder="发条弹幕，与好友跨时空同屏互动..."
                className="flex-1 px-3 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-slate-800/90 border border-transparent focus:border-brand-300 focus:outline-none"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-xs font-medium inline-flex items-center gap-1"
              >
                <Send className="w-3 h-3" />
                发送
              </button>
            </form>

            {/* Stream Enhance & Playback Utilities */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Vertical / Widescreen toggle (great for 短剧!) */}
              <button
                type="button"
                onClick={() => setVerticalMode((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  verticalMode
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-300'
                    : 'bg-slate-100 dark:bg-slate-800 border-transparent text-slate-600 dark:text-slate-300'
                }`}
                title="切换竖屏短剧 / 横屏影院比例"
              >
                {verticalMode ? (
                  <Smartphone className="w-3.5 h-3.5" />
                ) : (
                  <Tv className="w-3.5 h-3.5" />
                )}
                {verticalMode ? '竖屏短剧' : '宽屏模式'}
              </button>

              {/* Proxy acceleration toggle */}
              <button
                type="button"
                onClick={() => {
                  pendingSeekRef.current = videoRef.current?.currentTime || 0;
                  setUseProxy((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  useProxy
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-300'
                    : 'bg-slate-100 dark:bg-slate-800 border-transparent text-slate-600 dark:text-slate-300'
                }`}
                title="如遇跨域或卡顿可开启服务端流媒体代理"
              >
                <Shield className="w-3.5 h-3.5" />
                {useProxy ? '代理加速中' : '直连播放'}
              </button>

              {/* Kazumi Sharpen / Filter Preset */}
              <div className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
                <Sparkles className="w-3.5 h-3.5 text-brand-500" />
                <select
                  value={filterPreset}
                  onChange={(e) =>
                    setFilterPreset(e.target.value as VideoFilterPreset)
                  }
                  className="bg-transparent focus:outline-none text-xs font-medium"
                >
                  {Object.entries(FILTER_LABELS).map(([k, label]) => (
                    <option key={k} value={k} className="dark:bg-slate-900">
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Speed selector */}
              <select
                value={playbackRate}
                onChange={(e) => setPlaybackRate(Number(e.target.value))}
                className="px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium focus:outline-none"
              >
                {[0.75, 1, 1.25, 1.5, 2, 3].map((r) => (
                  <option key={r} value={r} className="dark:bg-slate-900">
                    {r}x 倍速
                  </option>
                ))}
              </select>

              {/* iOS AirPlay 投屏 & 原生全屏 */}
              {isIosBrowser() && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const v: any = videoRef.current;
                      if (v?.webkitShowPlaybackTargetPicker) {
                        v.webkitShowPlaybackTargetPicker();
                      }
                    }}
                    className="p-1.5 rounded-lg bg-[#f6fcf8] dark:bg-slate-800 border border-[#e0f2e8] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-brand-600"
                    title="AirPlay 隔空投屏到电视"
                  >
                    <Airplay className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const v: any = videoRef.current;
                      if (v?.webkitEnterFullscreen) {
                        v.webkitEnterFullscreen();
                      }
                    }}
                    className="p-1.5 rounded-lg bg-[#f6fcf8] dark:bg-slate-800 border border-[#e0f2e8] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-brand-600"
                    title="iOS 原生全屏"
                  >
                    <Maximize className="w-4 h-4" />
                  </button>
                </>
              )}

              {/* PiP */}
              <button
                type="button"
                onClick={() => {
                  const v: any = videoRef.current;
                  if (v?.webkitSupportsPresentationMode?.('picture-in-picture')) {
                    const nextMode =
                      v.webkitPresentationMode === 'picture-in-picture'
                        ? 'inline'
                        : 'picture-in-picture';
                    v.webkitSetPresentationMode(nextMode);
                    return;
                  }
                  if (document.pictureInPictureElement) {
                    document.exitPictureInPicture().catch(() => {});
                  } else {
                    videoRef.current?.requestPictureInPicture?.().catch(() => {});
                  }
                }}
                className="p-1.5 rounded-lg bg-[#f6fcf8] dark:bg-slate-800 border border-[#e0f2e8] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-brand-600"
                title="画中画播放"
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Media Metadata Summary Card */}
          <div className="p-4 rounded-xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] flex gap-4">
            {activeMedia.cover && (
              <img
                src={proxyImageUrl(activeMedia.cover)}
                alt={activeMedia.title}
                className="w-20 h-28 rounded-lg object-cover shrink-0 hidden sm:block"
              />
            )}
            <div className="space-y-1.5 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-medium text-slate-700 dark:text-slate-200">
                  {activeMedia.subCategory || CATEGORY_LABELS[activeMedia.category]}
                </span>
                {activeMedia.year && <span>{activeMedia.year}</span>}
                {activeMedia.area && <span>· {activeMedia.area}</span>}
                {activeMedia.score && (
                  <span className="text-amber-500 font-semibold">
                    ★ {activeMedia.score}
                  </span>
                )}
                <span>· 当前源: {activeMedia.sourceName}</span>
              </div>
              {activeMedia.actors && (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  主演：{activeMedia.actors}
                </p>
              )}
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                {activeMedia.description || '暂无剧情简介'}
              </p>
            </div>
          </div>
        </div>

        {/* Right Panel: Multi-Source Speed Switcher + Episode Selector + Watch-Together Chat */}
        <div className="lg:col-span-4 space-y-4">
          {/* 1. 多源一键秒切 + 实时测速优选面板 */}
          <div className="p-4 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] space-y-3 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold flex items-center gap-1.5">
                <CuteNavIcon name="sources" className="w-5 h-5" />
                多源智能优选 ({alternatives.length})
              </h2>
              {!isOfflineMode && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !autoProbeEnabled;
                      setAutoProbeEnabled(next);
                      localStorage.setItem(AUTO_PROBE_STORAGE_KEY, next ? '1' : '0');
                    }}
                    className={`px-2 py-0.5 rounded-lg text-[11px] font-medium border transition-colors ${
                      autoProbeEnabled
                        ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200'
                        : 'bg-[#f6fcf8] dark:bg-slate-800 border-transparent text-slate-400'
                    }`}
                    title="打开影片前自动测速并选择最快不卡的线路"
                  >
                    自动测速:{autoProbeEnabled ? '开' : '关'}
                  </button>
                  <button
                    type="button"
                    disabled={probingStreams}
                    onClick={handleManualReprobe}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-brand-100 hover:bg-brand-200/80 text-brand-700 border border-brand-200 disabled:opacity-50 transition-colors"
                    title="立即重新测速并自动切换到最流畅线路"
                  >
                    <Zap className={`w-3 h-3 ${probingStreams ? 'animate-spin' : ''}`} />
                    {probingStreams ? '测速中...' : '测速选最快'}
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {alternatives.map((alt) => {
                const active = alt.sourceId === activeMedia.sourceId;
                const altPrefix = `${alt.sourceId}:${alt.vodId}::`;
                const bestAltProbe = Object.values(probeResults)
                  .filter((r) => r.id.startsWith(altPrefix))
                  .sort((a, b) => b.score - a.score)[0];
                return (
                  <button
                    key={alt.uid}
                    type="button"
                    onClick={() => handleSwitchSource(alt)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all border ${
                      active
                        ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200 font-semibold'
                        : bestAltProbe && !bestAltProbe.ok
                        ? 'bg-slate-50 dark:bg-slate-900/50 border-transparent text-slate-400 opacity-70 hover:opacity-100'
                        : 'bg-[#f6fcf8] dark:bg-slate-800/90 border-transparent text-slate-600 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span>{alt.sourceName}</span>
                    {bestAltProbe && <SpeedBadge result={bestAltProbe} compact />}
                  </button>
                );
              })}
            </div>

            {/* Routes inside active source */}
            {currentRoutes.length > 1 && (
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto">
                {currentRoutes.map((rt, idx) => {
                  const rtProbe =
                    probeResults[`${activeMedia.sourceId}:${activeMedia.vodId}::${idx}`];
                  return (
                    <button
                      key={rt.name + idx}
                      type="button"
                      onClick={() => {
                        setRouteIndex(idx);
                        setEpisodeIndex(
                          Math.min(episodeIndex, Math.max(0, rt.episodes.length - 1))
                        );
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs whitespace-nowrap border ${
                        idx === routeIndex
                          ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200 font-semibold'
                          : 'border-transparent text-slate-500 hover:bg-brand-50 hover:text-brand-700 dark:hover:text-slate-200'
                      }`}
                    >
                      <span>{rt.name}</span>
                      {rtProbe && <SpeedBadge result={rtProbe} compact />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. 选集列表 (支持批量勾选离线下载) */}
          <div className="p-4 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold">
                选集播放 ({currentEpisodes.length})
              </h2>
              {!isOfflineMode && currentEpisodes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setBatchDownloadMode((v) => !v);
                    setSelectedDownloadEps([]);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                    batchDownloadMode
                      ? 'bg-brand-600 text-white'
                      : 'bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 hover:bg-brand-100'
                  }`}
                >
                  <Download className="w-3 h-3" />
                  {batchDownloadMode ? '退出批量下载' : '批量缓存'}
                </button>
              )}
            </div>

            {batchDownloadMode && (
              <div className="p-2.5 rounded-xl bg-[#f4fbf7] dark:bg-brand-950/30 border border-[#cce8d8] dark:border-brand-800 flex items-center justify-between gap-2 text-xs">
                <span className="text-brand-800 dark:text-brand-200">
                  已选 {selectedDownloadEps.length} 集
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const sliceIndices = visibleEpisodes.map(
                        (_, i) => epOffset + i
                      );
                      setSelectedDownloadEps(sliceIndices);
                    }}
                    className="px-2 py-1 rounded-md bg-white dark:bg-slate-800 border border-[#dcefe4] dark:border-slate-700"
                  >
                    全选本页
                  </button>
                  <button
                    type="button"
                    disabled={selectedDownloadEps.length === 0}
                    onClick={() =>
                      handleEnqueueDownloadEpisodes(selectedDownloadEps)
                    }
                    className="px-2.5 py-1 rounded-md bg-brand-600 disabled:opacity-40 text-white font-semibold"
                  >
                    开始下载
                  </button>
                </div>
              </div>
            )}

            {epChunks.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {epChunks.map((chunk, idx) => (
                  <button
                    key={chunk.label}
                    type="button"
                    onClick={() => setEpRangeIdx(idx)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap border ${
                      idx === epRangeIdx
                        ? 'bg-brand-100 text-brand-700 border-brand-200 font-semibold'
                        : 'bg-[#f6fcf8] dark:bg-slate-800 border-transparent text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {chunk.label}集
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 gap-2 max-h-[340px] overflow-y-auto pr-1">
              {visibleEpisodes.map((ep, idx) => {
                const actualIdx = epOffset + idx;
                const active = actualIdx === episodeIndex;
                const checked = selectedDownloadEps.includes(actualIdx);
                return (
                  <button
                    key={`${ep.title}-${actualIdx}`}
                    type="button"
                    onClick={() => {
                      if (batchDownloadMode) {
                        setSelectedDownloadEps((prev) =>
                          prev.includes(actualIdx)
                            ? prev.filter((x) => x !== actualIdx)
                            : [...prev, actualIdx]
                        );
                      } else {
                        handleSelectEpisode(actualIdx);
                      }
                    }}
                    className={`px-2 py-2 rounded-xl text-xs font-medium truncate transition-all border ${
                      batchDownloadMode
                        ? checked
                          ? 'bg-brand-100 text-brand-700 border-brand-300 font-semibold'
                          : 'bg-[#f6fcf8] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-[#e0f2e8] dark:border-slate-700'
                        : active
                        ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200 font-semibold'
                        : 'bg-[#f6fcf8] dark:bg-slate-800/80 border-transparent text-slate-600 dark:text-slate-200 hover:bg-brand-50 dark:hover:bg-slate-700'
                    }`}
                    title={ep.title}
                  >
                    {batchDownloadMode && checked ? `✓ ${ep.title}` : ep.title}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. 好友一起看实时互动聊天框 (当开启放映室时显示) */}
          {roomId && (
            <div className="p-4 rounded-xl bg-white dark:bg-[#111c16] border border-emerald-500/40 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                  <MessageSquare className="w-4 h-4" />
                  好友放映室实时聊天 ({roomId})
                </h2>
                <button
                  type="button"
                  onClick={() => setRoomId('')}
                  className="text-xs text-slate-400 hover:text-rose-500"
                >
                  退出房间
                </button>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {roomMembers.map((m) => (
                  <span
                    key={m.clientId}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-slate-100 dark:bg-slate-800"
                  >
                    <span>{m.emoji}</span>
                    <span>{m.name}</span>
                  </span>
                ))}
              </div>

              <div className="h-44 overflow-y-auto space-y-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 text-xs">
                {roomMessages.map((m) => (
                  <div
                    key={m.id}
                    className={
                      m.isSystem
                        ? 'text-center text-[11px] text-slate-400 py-0.5'
                        : 'flex items-start gap-1.5'
                    }
                  >
                    {!m.isSystem && (
                      <span className="font-semibold shrink-0" style={{ color: m.senderColor }}>
                        {m.senderEmoji} {m.senderName}:
                      </span>
                    )}
                    <span className="text-slate-700 dark:text-slate-200 break-words">
                      {m.text}
                    </span>
                  </div>
                ))}
              </div>

              <form onSubmit={handleSendRoomChat} className="flex gap-2">
                <input
                  type="text"
                  value={roomChatInput}
                  onChange={(e) => setRoomChatInput(e.target.value)}
                  placeholder="边看边聊（自动同步为房间弹幕）..."
                  className="flex-1 px-3 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-slate-800 focus:outline-none"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                >
                  发送
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      {/* 安利给朋友弹窗 */}
      {showRecModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleRecommendSubmit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-bold">
              把《{activeMedia.title}》安利给朋友
            </h3>

            <div className="flex items-center gap-2 text-sm">
              <span className="text-slate-500 text-xs">推荐指数：</span>
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRecRating(star)}
                  className={`text-lg ${
                    star <= recRating ? 'text-amber-400' : 'text-slate-300 dark:text-slate-700'
                  }`}
                >
                  ★
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              required
              value={recComment}
              onChange={(e) => setRecComment(e.target.value)}
              placeholder="写一句安利理由，比如：节奏超快、反转高能，周末必看！"
              className="w-full rounded-xl p-3 text-sm bg-slate-100 dark:bg-slate-800/90 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRecModal(false)}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-brand-600 text-white"
              >
                {recSent ? '已发布到好友安利墙 ✓' : '发布安利'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
