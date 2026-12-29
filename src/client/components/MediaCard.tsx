import React, { useState } from 'react';
import { Layers, Play, Star } from 'lucide-react';
import { proxyImageUrl } from '../api';
import { MediaCategory } from '../../shared/types';

export const CATEGORY_LABELS: Record<MediaCategory, string> = {
  all: '全部',
  tv: '电视剧',
  short: '短剧',
  anime: '动漫',
  movie: '电影',
  variety: '综艺',
};

interface MediaCardProps {
  title: string;
  cover?: string;
  remarks?: string;
  score?: string;
  category?: MediaCategory;
  subCategory?: string;
  sourceCount?: number;
  sourceBadge?: string;
  progressText?: string;
  onClick: () => void;
}

export const MediaCard: React.FC<MediaCardProps> = ({
  title,
  cover,
  remarks,
  score,
  category,
  subCategory,
  sourceCount,
  sourceBadge,
  progressText,
  onClick,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedCover = cover && !imgFailed ? proxyImageUrl(cover) : '';

  return (
    <button
      type="button"
      onClick={onClick}
      className="group text-left flex flex-col focus:outline-none"
    >
      <div className="relative w-full aspect-[2/3] rounded-2xl overflow-hidden bg-[#eef9f2] dark:bg-[#15241c] ring-1 ring-[#dff2e7] dark:ring-[#22382c] shadow-sm transition-all duration-200 group-hover:-translate-y-1 group-hover:shadow-md group-hover:ring-brand-200">
        {resolvedCover ? (
          <img
            src={resolvedCover}
            alt={title}
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-3 bg-gradient-to-br from-slate-200 to-slate-300 dark:from-slate-800 dark:to-slate-900 text-slate-500 dark:text-slate-400">
            <span className="text-2xl mb-1.5">🎬</span>
            <span className="text-xs font-medium text-center line-clamp-2">
              {title}
            </span>
          </div>
        )}

        {/* Top Badges */}
        <div className="absolute top-2 left-2 right-2 flex items-start justify-between gap-1 pointer-events-none">
          {score && Number(score) > 0 ? (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-semibold bg-black/65 backdrop-blur-md text-amber-400">
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              {score}
            </span>
          ) : category && category !== 'all' ? (
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-black/55 backdrop-blur-md text-white/90">
              {subCategory || CATEGORY_LABELS[category]}
            </span>
          ) : (
            <span />
          )}

          {sourceCount && sourceCount > 1 ? (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-brand-600/90 backdrop-blur-md text-white shadow-sm">
              <Layers className="w-2.5 h-2.5" />
              {sourceCount}源
            </span>
          ) : sourceBadge ? (
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-black/60 backdrop-blur-md text-slate-200 truncate max-w-[84px]">
              {sourceBadge}
            </span>
          ) : null}
        </div>

        {/* Bottom Gradient & Remarks */}
        {(remarks || progressText) && (
          <div className="absolute inset-x-0 bottom-0 pt-6 pb-1.5 px-2 bg-gradient-to-t from-black/85 via-black/45 to-transparent pointer-events-none">
            <p className="text-[11px] font-medium text-white/95 truncate">
              {progressText || remarks}
            </p>
          </div>
        )}

        {/* Hover Play Overlay */}
        <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
          <div className="w-10 h-10 rounded-full bg-brand-100/95 text-brand-700 border border-brand-200 flex items-center justify-center shadow-lg transform scale-90 group-hover:scale-100 transition-transform">
            <Play className="w-4 h-4 fill-current ml-0.5" />
          </div>
        </div>
      </div>

      <h3 className="mt-2 text-sm font-medium text-slate-800 dark:text-slate-100 line-clamp-1 group-hover:text-brand-600 dark:group-hover:text-brand-400 transition-colors">
        {title}
      </h3>
    </button>
  );
};
