import React, { useEffect, useState } from 'react';
import {
  Play,
  Radio,
  Sparkles,
  ThumbsUp,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { api, proxyImageUrl } from '../api';
import { ChibiMascot, CuteNavIcon } from '../components/CuteIcons';
import { CATEGORY_LABELS } from '../components/MediaCard';
import {
  MediaCategory,
  RecommendationPost,
  UserProfile,
} from '../../shared/types';

interface FriendsViewProps {
  currentProfile: UserProfile;
  profiles: UserProfile[];
  onSwitchProfile: (profile: UserProfile) => void;
  onProfilesChanged: (profiles: UserProfile[]) => void;
  onPlayDirect: (
    sourceId: string,
    vodId: string,
    routeIdx?: number,
    epIdx?: number,
    timeSec?: number,
    joinRoomId?: string
  ) => void;
  onQuickSearchAndPlay: (title: string, category?: MediaCategory) => void;
}

const EMOJI_OPTIONS = ['🍿', '🌸', '⚡', '🦊', '🎮', '🐱', '🌙', '🔥'];
const COLOR_OPTIONS = ['#0c8ee6', '#ec4899', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444'];

export const FriendsView: React.FC<FriendsViewProps> = ({
  currentProfile,
  profiles,
  onSwitchProfile,
  onProfilesChanged,
  onPlayDirect,
  onQuickSearchAndPlay,
}) => {
  const [rooms, setRooms] = useState<any[]>([]);
  const [recommendations, setRecommendations] = useState<RecommendationPost[]>(
    []
  );
  const [joinCode, setJoinCode] = useState('');
  const [joinError, setJoinError] = useState('');

  // New friend profile form
  const [newName, setNewName] = useState('');
  const [newEmoji, setNewEmoji] = useState('🍿');
  const [newColor, setNewColor] = useState('#10b981');

  const refreshData = () => {
    api.getRooms().then((r) => setRooms(r.rooms)).catch(() => {});
    api
      .getRecommendations()
      .then((r) => setRecommendations(r.recommendations))
      .catch(() => {});
  };

  useEffect(() => {
    refreshData();
  }, []);

  const handleJoinByCode = (e: React.FormEvent) => {
    e.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (!code) return;
    const matched = rooms.find((r) => r.roomId === code);
    if (!matched) {
      setJoinError('未找到该房间号，请确认朋友仍在放映室中');
      return;
    }
    setJoinError('');
    onPlayDirect(
      matched.sourceId,
      matched.vodId,
      matched.routeIndex,
      matched.episodeIndex,
      matched.currentTime,
      matched.roomId
    );
  };

  const handleCreateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const res = await api.createProfile(newName.trim(), newEmoji, newColor);
    onProfilesChanged(res.profiles);
    onSwitchProfile(res.profile);
    setNewName('');
  };

  const handleToggleLike = async (id: string) => {
    const res = await api.likeRecommendation(id, currentProfile.id);
    setRecommendations(res.recommendations);
  };

  const handleDeleteRec = async (id: string) => {
    const res = await api.deleteRecommendation(id);
    setRecommendations(res.recommendations);
  };

  return (
    <div className="space-y-8 pb-12">
      {/* 1. 我和朋友们的身份档案切换 (免注册轻量共享) */}
      <section className="p-5 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] space-y-4">
        <div className="flex items-center gap-3">
          <ChibiMascot variant="avatar" className="w-12 h-12 shrink-0 ring-2 ring-brand-100 hidden sm:block" />
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <CuteNavIcon name="friends" className="w-6 h-6" />
              我和朋友们的专属档案
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              每位朋友选择自己的档案后，追剧收藏夹与观看进度将各自独立保存、跨设备同步
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {profiles.map((p) => {
            const active = p.id === currentProfile.id;
            return (
              <div
                key={p.id}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border cursor-pointer transition-all ${
                  active
                    ? 'border-brand-200 bg-brand-100/80 dark:bg-brand-900/40 dark:border-brand-700 text-brand-800 dark:text-brand-100'
                    : 'border-[#e0f2e8] dark:border-[#1f3328] hover:bg-brand-50 hover:border-brand-200'
                }`}
                onClick={() => onSwitchProfile(p)}
              >
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center text-sm"
                  style={{ backgroundColor: `${p.avatarColor}25` }}
                >
                  {p.emoji}
                </span>
                <div className="text-xs">
                  <div className="font-semibold">{p.name}</div>
                  <div className="text-[10px] text-slate-400">
                    {active ? '当前使用中' : '点击切换'}
                  </div>
                </div>
                {p.role !== 'owner' && !active && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      api.deleteProfile(p.id).then((r) => onProfilesChanged(r.profiles));
                    }}
                    className="ml-1 text-slate-400 hover:text-rose-500"
                    title="移除档案"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <form
          onSubmit={handleCreateProfile}
          className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-2"
        >
          <select
            value={newEmoji}
            onChange={(e) => setNewEmoji(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-sm"
          >
            {EMOJI_OPTIONS.map((em) => (
              <option key={em} value={em}>
                {em}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1">
            {COLOR_OPTIONS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setNewColor(c)}
                className={`w-4 h-4 rounded-full ${
                  newColor === c ? 'ring-2 ring-offset-1 ring-brand-500' : 'opacity-70'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>

          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="输入新朋友昵称..."
            className="px-3 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-slate-800 focus:outline-none focus:ring-1 focus:ring-brand-200"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-xs font-semibold"
          >
            <UserPlus className="w-3.5 h-3.5" />
            添加朋友档案
          </button>
        </form>
      </section>

      {/* 2. 好友一起看同步放映室 */}
      <section className="p-5 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Radio className="w-5 h-5 text-emerald-500" />
              好友一起看 · 同步放映室
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              在任意视频播放页点击右上角「好友一起看」即可建房，支持进度同步与实时同屏弹幕
            </p>
          </div>

          <form onSubmit={handleJoinByCode} className="flex items-center gap-2">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="输入6位放映室码..."
              className="px-3 py-1.5 rounded-lg text-xs bg-slate-100 dark:bg-slate-800 uppercase focus:outline-none"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
            >
              加入房间
            </button>
          </form>
        </div>

        {joinError && <p className="text-xs text-rose-500">{joinError}</p>}

        {rooms.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400 bg-slate-50 dark:bg-slate-900/40 rounded-xl">
            当前暂无正在开启的放映室，快去挑一部剧点击「好友一起看」邀请朋友吧！
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {rooms.map((room) => (
              <div
                key={room.roomId}
                className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    房间码 {room.roomId} · {room.memberCount} 人同看
                  </div>
                  <div className="text-sm font-semibold truncate mt-0.5">
                    《{room.mediaTitle}》{room.episodeTitle}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    发起人：{room.hostName}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onPlayDirect(
                      room.sourceId,
                      room.vodId,
                      room.routeIndex,
                      room.episodeIndex,
                      room.currentTime,
                      room.roomId
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold shrink-0"
                >
                  进入
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. 好友安利墙 (片单广场) */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-amber-500" />
            好友安利墙 · 宝藏片单共享
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            看到好看的短剧、番剧或电影，点击播放页「安利给朋友」就能分享到这里
          </p>
        </div>

        {recommendations.length === 0 ? (
          <div className="p-10 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] text-center text-xs text-slate-400">
            安利墙还是空的，去播放一部好剧发表第一条安利吧！
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {recommendations.map((rec) => (
              <div
                key={rec.id}
                className="p-4 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] flex gap-4"
              >
                {rec.cover && (
                  <img
                    src={proxyImageUrl(rec.cover)}
                    alt={rec.title}
                    className="w-20 h-28 rounded-xl object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
                  />
                )}
                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold">
                        <span>{rec.authorEmoji}</span>
                        <span>{rec.authorName}</span>
                        <span className="text-slate-400 font-normal">安利了</span>
                      </span>
                      <span className="text-xs text-amber-400">
                        {'★'.repeat(rec.rating)}
                      </span>
                    </div>

                    <h3 className="text-sm font-bold truncate">
                      《{rec.title}》
                      <span className="ml-1.5 text-[11px] font-normal px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                        {CATEGORY_LABELS[rec.category]}
                      </span>
                    </h3>

                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      “{rec.comment}”
                    </p>
                  </div>

                  <div className="pt-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleLike(rec.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs ${
                          rec.likes.includes(currentProfile.id)
                            ? 'bg-brand-500/15 text-brand-600 dark:text-brand-400 font-semibold'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        <ThumbsUp className="w-3 h-3" />
                        {rec.likes.length}
                      </button>

                      {(rec.profileId === currentProfile.id ||
                        currentProfile.role === 'owner') && (
                        <button
                          type="button"
                          onClick={() => handleDeleteRec(rec.id)}
                          className="text-slate-400 hover:text-rose-500 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        rec.sourceId && rec.vodId
                          ? onPlayDirect(rec.sourceId, rec.vodId)
                          : onQuickSearchAndPlay(rec.title, rec.category)
                      }
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-brand-500 hover:bg-brand-600 text-white text-xs font-semibold"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      立即观看
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
