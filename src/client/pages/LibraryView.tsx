import React, { useState } from 'react';
import { Heart, History, Trash2 } from 'lucide-react';
import {
  FavoriteItem,
  UserProfile,
  WatchHistoryItem,
} from '../../shared/types';
import { ChibiMascot, CuteNavIcon } from '../components/CuteIcons';
import { MediaCard } from '../components/MediaCard';

interface LibraryViewProps {
  profile: UserProfile;
  favorites: FavoriteItem[];
  history: WatchHistoryItem[];
  onPlayDirect: (
    sourceId: string,
    vodId: string,
    routeIdx?: number,
    epIdx?: number,
    timeSec?: number
  ) => void;
  onClearHistory: () => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  profile,
  favorites,
  history,
  onPlayDirect,
  onClearHistory,
}) => {
  const [tab, setTab] = useState<'favorites' | 'history'>('favorites');

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('favorites')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs md:text-sm font-semibold transition-all border ${
              tab === 'favorites'
                ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200'
                : 'bg-white dark:bg-[#111c16] border-[#e0f2e8] dark:border-[#1f3328] text-slate-600 dark:text-slate-300 hover:bg-brand-50'
            }`}
          >
            <CuteNavIcon name="library" className="w-5 h-5" />
            {profile.name} 的追剧收藏 ({favorites.length})
          </button>

          <button
            type="button"
            onClick={() => setTab('history')}
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs md:text-sm font-semibold transition-all border ${
              tab === 'history'
                ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200'
                : 'bg-white dark:bg-[#111c16] border-[#e0f2e8] dark:border-[#1f3328] text-slate-600 dark:text-slate-300 hover:bg-brand-50'
            }`}
          >
            <History className="w-4 h-4" />
            观看历史 ({history.length})
          </button>
        </div>

        {tab === 'history' && history.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs text-rose-500 hover:bg-rose-500/10 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            清空历史
          </button>
        )}
      </div>

      {tab === 'favorites' ? (
        favorites.length === 0 ? (
          <div className="py-16 rounded-3xl bg-white dark:bg-[#111c16] border border-[#e0f2e8] dark:border-[#1f3328] flex flex-col items-center justify-center text-center text-slate-400 text-sm space-y-2">
            <ChibiMascot variant="welcome" floating className="w-24 h-24" />
            <p>还没有收藏任何剧集或动漫，在播放页点击「加入追剧」即可收藏到这里～</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
            {favorites.map((f) => (
              <MediaCard
                key={`${f.sourceId}-${f.vodId}`}
                title={f.title}
                cover={f.cover}
                remarks={f.remarks}
                category={f.category}
                sourceBadge={f.sourceName}
                onClick={() => onPlayDirect(f.sourceId, f.vodId)}
              />
            ))}
          </div>
        )
      ) : history.length === 0 ? (
        <div className="py-16 rounded-3xl bg-white dark:bg-[#111c16] border border-[#e0f2e8] dark:border-[#1f3328] flex flex-col items-center justify-center text-center text-slate-400 text-sm space-y-2">
          <ChibiMascot variant="search" floating className="w-24 h-24" />
          <p>暂无观看记录，播放任意影片会自动记住集数与秒数进度哦～</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {history.map((h) => {
            const mins = Math.floor(h.currentTime / 60);
            const secs = String(Math.floor(h.currentTime % 60)).padStart(2, '0');
            return (
              <MediaCard
                key={`${h.sourceId}-${h.vodId}`}
                title={h.title}
                cover={h.cover}
                category={h.category}
                sourceBadge={h.sourceName}
                progressText={`${h.episodeTitle} · ${mins}:${secs}`}
                onClick={() =>
                  onPlayDirect(
                    h.sourceId,
                    h.vodId,
                    h.routeIndex,
                    h.episodeIndex,
                    h.currentTime
                  )
                }
              />
            );
          })}
        </div>
      )}
    </div>
  );
};
