import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderCog,
  FolderOpen,
  HardDriveDownload,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  WifiOff,
} from 'lucide-react';
import {
  api,
  isNativeIosApp,
  isStandaloneAndroid,
  proxyImageUrl,
  resolveOfflineUrl,
} from '../api';
import { ChibiMascot, CuteNavIcon } from '../components/CuteIcons';
import { CATEGORY_LABELS } from '../components/MediaCard';
import { DownloadTaskItem } from '../../shared/types';

interface DownloadsViewProps {
  onPlayOffline: (task: DownloadTaskItem) => void;
  onActiveCountChange?: (active: number) => void;
}

function formatBytes(bytes = 0): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const DownloadsView: React.FC<DownloadsViewProps> = ({
  onPlayOffline,
  onActiveCountChange,
}) => {
  const [downloads, setDownloads] = useState<DownloadTaskItem[]>([]);
  const [downloadsDir, setDownloadsDir] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');
  const [filter, setFilter] = useState<'all' | 'completed' | 'active'>('all');

  // Change Download Directory panel state
  const [editingDir, setEditingDir] = useState(false);
  const [dirInput, setDirInput] = useState('');
  const [savingDir, setSavingDir] = useState(false);

  const isElectronDesktop = Boolean(
    typeof window !== 'undefined' && window.KazeDesktop?.selectDownloadDirectory
  );
  const onAndroid = isStandaloneAndroid();
  const onNativeIos = isNativeIosApp();

  const fetchList = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.getDownloads();
      setDownloads(res.downloads || []);
      setDownloadsDir(res.downloadsDir || '');
      if (onActiveCountChange) {
        const active = (res.downloads || []).filter(
          (d) => d.status === 'downloading' || d.status === 'queued'
        ).length;
        onActiveCountChange(active);
      }
    } catch {
      // ignore
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchList(false);
  }, []);

  useEffect(() => {
    const hasActive = downloads.some(
      (d) => d.status === 'downloading' || d.status === 'queued'
    );
    if (!hasActive) return;
    const timer = window.setInterval(() => fetchList(true), 1200);
    return () => window.clearInterval(timer);
  }, [downloads]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3200);
  };

  const handlePickOrEditDir = async () => {
    if (isElectronDesktop && window.KazeDesktop?.selectDownloadDirectory) {
      try {
        const picked = await window.KazeDesktop.selectDownloadDirectory(
          downloadsDir
        );
        if (!picked.canceled && picked.path) {
          setSavingDir(true);
          const saved = await api.setDownloadDir(picked.path);
          setDownloadsDir(saved.downloadsDir);
          showToast(`下载保存目录已更新为：${saved.downloadsDir}`);
        }
      } catch (err: any) {
        showToast(err?.message || '更改下载目录失败');
      } finally {
        setSavingDir(false);
      }
      return;
    }

    // Android or Web Server: open clean inline folder editor
    if (onAndroid) {
      const parts = downloadsDir.split('/').filter(Boolean);
      setDirInput(parts[parts.length - 1] || 'MintBox');
    } else {
      setDirInput(downloadsDir);
    }
    setEditingDir((v) => !v);
  };

  const handleSaveDirSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDir(true);
    try {
      const saved = await api.setDownloadDir(dirInput.trim());
      setDownloadsDir(saved.downloadsDir);
      setEditingDir(false);
      showToast(`下载位置已更改为：${saved.downloadsDir}`);
    } catch (err: any) {
      showToast(err?.message || '无法使用该目录，请检查路径是否可写');
    } finally {
      setSavingDir(false);
    }
  };

  const handleResetDefaultDir = async () => {
    setSavingDir(true);
    try {
      const saved = await api.setDownloadDir('');
      setDownloadsDir(saved.downloadsDir);
      setEditingDir(false);
      showToast(`已恢复默认下载目录：${saved.downloadsDir}`);
    } catch (err: any) {
      showToast(err?.message || '恢复默认目录失败');
    } finally {
      setSavingDir(false);
    }
  };

  const handleOpenFolder = async () => {
    try {
      const res = await api.openOrExportDownload();
      showToast(res.message || `保存位置：${res.path || downloadsDir}`);
    } catch {
      showToast('无法直接打开目录，请查看上方保存路径');
    }
  };

  const handleExportOrSave = async (task: DownloadTaskItem) => {
    if (onAndroid) {
      const res = await api.openOrExportDownload(task.id);
      showToast(res.message || '已导出到手机系统 Download 目录');
    } else if (task.saveFileUrl) {
      const a = document.createElement('a');
      a.href = resolveOfflineUrl(task.saveFileUrl);
      a.download = task.fileName || `${task.title}_${task.episodeTitle}.ts`;
      a.click();
    }
  };

  const completedCount = downloads.filter((d) => d.status === 'completed').length;
  const activeCount = downloads.filter(
    (d) => d.status === 'downloading' || d.status === 'queued'
  ).length;
  const totalBytes = downloads.reduce(
    (sum, d) => sum + (d.downloadedBytes || 0),
    0
  );

  const visibleList = downloads.filter((d) => {
    if (filter === 'completed') return d.status === 'completed';
    if (filter === 'active')
      return d.status === 'downloading' || d.status === 'queued';
    return true;
  });

  return (
    <div className="space-y-5 pb-12">
      {/* Header Banner + Editable Download Directory */}
      <div className="p-5 rounded-2xl bg-white dark:bg-[#111c16] border border-[#e0f2e8] dark:border-[#1f3328] shadow-sm space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <ChibiMascot variant="welcome" className="w-12 h-12 shrink-0 hidden sm:block" />
            <div className="space-y-1">
              <h1 className="text-lg font-bold flex items-center gap-2 text-slate-700 dark:text-slate-100">
                <CuteNavIcon name="downloads" className="w-6 h-6" />
                离线下载中心
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                下载前自动测速优选最快线路，支持 M3U8 自动解密合并与 MP4 缓存，断网也能随时离线看～
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-3 py-1.5 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 text-xs font-semibold border border-brand-100 dark:border-brand-800/50">
              已占用 {formatBytes(totalBytes)}
            </span>
            <button
              type="button"
              onClick={() => fetchList(false)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-[#f6fcf8] dark:bg-slate-800 border border-[#dff2e7] dark:border-slate-700 hover:bg-brand-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              />
              刷新
            </button>
            {!onAndroid && (
              <button
                type="button"
                onClick={handleOpenFolder}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-brand-100 hover:bg-brand-200/80 text-brand-700 border border-brand-200 transition-colors"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                打开文件夹
              </button>
            )}
          </div>
        </div>

        {/* Download Location Bar */}
        <div className="p-3 rounded-xl bg-[#f6fcf8] dark:bg-[#15241c] border border-[#e0f2e8] dark:border-[#21382c] flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-slate-400">当前下载保存位置</div>
            <div className="text-xs font-medium text-brand-700 dark:text-brand-300 truncate">
              {downloadsDir || '默认应用下载目录'}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={savingDir}
              onClick={handlePickOrEditDir}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-[#111c16] border border-brand-200 dark:border-brand-800 text-xs font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-50 transition-colors"
            >
              <FolderCog className="w-3.5 h-3.5" />
              {isElectronDesktop ? '更改保存文件夹' : '更改下载位置'}
            </button>

            {isElectronDesktop && (
              <button
                type="button"
                onClick={() => {
                  setDirInput(downloadsDir);
                  setEditingDir((v) => !v);
                }}
                className="px-2.5 py-1.5 rounded-xl text-xs text-slate-500 hover:text-brand-700 hover:bg-brand-50"
              >
                手动输入
              </button>
            )}
          </div>
        </div>

        {/* Inline Directory Editor (Android / Server / Manual PC path) */}
        {editingDir && (
          <form
            onSubmit={handleSaveDirSubmit}
            className="p-3 rounded-xl bg-brand-50/70 dark:bg-brand-950/30 border border-brand-200/80 dark:border-brand-800 space-y-2"
          >
            <div className="text-xs font-semibold text-brand-700 dark:text-brand-300">
              {onAndroid
                ? '自定义手机下载子文件夹名称（导出时也将保存至 Download/<文件夹名>）'
                : '输入新的本地下载目录完整路径（不存在将自动创建，已下载视频仍可离线播放）'}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={dirInput}
                onChange={(e) => setDirInput(e.target.value)}
                placeholder={
                  onAndroid ? '例如：我的追剧缓存 或 动漫下载' : '例如：D:\\Videos\\MintBox'
                }
                className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl text-xs bg-white dark:bg-slate-900 border border-brand-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-200"
              />
              <button
                type="submit"
                disabled={savingDir}
                className="px-3.5 py-1.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-semibold"
              >
                保存位置
              </button>
              <button
                type="button"
                disabled={savingDir}
                onClick={handleResetDefaultDir}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-[#dff2e7] dark:border-slate-700 text-xs text-slate-500"
              >
                恢复默认
              </button>
            </div>
          </form>
        )}
      </div>

      {toast && (
        <div className="px-4 py-2.5 rounded-xl bg-brand-100/80 dark:bg-brand-900/40 border border-brand-200 dark:border-brand-700 text-xs text-brand-800 dark:text-brand-200 font-medium">
          {toast}
        </div>
      )}

      {/* Filter Pills — Soft Light-Green Focus */}
      <div className="flex items-center gap-2 flex-wrap">
        {[
          { id: 'all', label: `全部任务 (${downloads.length})` },
          { id: 'completed', label: `已完成可离线播 (${completedCount})` },
          { id: 'active', label: `下载中 (${activeCount})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilter(item.id as any)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
              filter === item.id
                ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200 dark:border-brand-700'
                : 'bg-white dark:bg-[#111c16] border-[#e2f2e9] dark:border-[#1f3328] text-slate-600 dark:text-slate-300 hover:bg-brand-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Download Tasks List */}
      {loading && downloads.length === 0 ? (
        <div className="py-16 text-center text-slate-400 text-xs">
          正在读取本地离线缓存...
        </div>
      ) : visibleList.length === 0 ? (
        <div className="py-14 px-4 rounded-3xl bg-white dark:bg-[#111c16] border border-[#e0f2e8] dark:border-[#1f3328] flex flex-col items-center text-center space-y-2">
          <ChibiMascot variant="welcome" floating className="w-24 h-24" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            还没有离线缓存的视频哦～
          </p>
          <p className="text-xs text-slate-500">
            在任意视频播放页点击「极速下载本集」或「批量缓存」，少女会自动挑最快的线路帮你存到本机
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleList.map((task) => {
            const isDone = task.status === 'completed';
            const isRunning =
              task.status === 'downloading' || task.status === 'queued';
            const isFailed = task.status === 'failed';

            return (
              <div
                key={task.id}
                className="p-4 rounded-2xl bg-white dark:bg-[#111c16] border border-[#e0f2e8] dark:border-[#1f3328] shadow-sm flex gap-3.5"
              >
                {task.cover ? (
                  <img
                    src={proxyImageUrl(task.cover)}
                    alt={task.title}
                    className="w-20 h-28 rounded-xl object-cover shrink-0 bg-brand-50 dark:bg-slate-800"
                  />
                ) : (
                  <div className="w-20 h-28 rounded-xl bg-brand-50 dark:bg-slate-800 flex items-center justify-center text-2xl shrink-0">
                    🌿
                  </div>
                )}

                <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold truncate text-slate-700 dark:text-slate-100">
                        {task.title}
                      </h3>
                      <span className="text-[11px] px-2 py-0.5 rounded-md bg-brand-50 dark:bg-brand-900/40 text-brand-700 dark:text-brand-300 font-semibold shrink-0">
                        {task.episodeTitle}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-[11px] text-slate-500 flex-wrap">
                      <span>{CATEGORY_LABELS[task.category] || '影视'}</span>
                      <span>·</span>
                      <span>{task.sourceName || '直连源'}</span>
                      {task.downloadedBytes > 0 && (
                        <>
                          <span>·</span>
                          <span>{formatBytes(task.downloadedBytes)}</span>
                        </>
                      )}
                    </div>

                    {/* Progress Bar */}
                    <div className="pt-1 space-y-1">
                      <div className="w-full h-2 rounded-full bg-brand-50 dark:bg-slate-800 overflow-hidden border border-brand-100 dark:border-slate-700">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isFailed
                              ? 'bg-rose-400'
                              : isDone
                              ? 'bg-brand-400'
                              : 'bg-brand-400 animate-pulse'
                          }`}
                          style={{ width: `${task.progress || 0}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px]">
                        {isDone ? (
                          <span className="inline-flex items-center gap-1 text-brand-600 dark:text-brand-400 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            已缓存完成 · 支持无网播放
                          </span>
                        ) : isRunning ? (
                          <span className="text-brand-600 dark:text-brand-400 font-medium">
                            {task.status === 'queued'
                              ? '排队等待中...'
                              : `下载中 ${task.progress}%${
                                  task.totalSegments
                                    ? ` (${task.doneSegments || 0}/${task.totalSegments}分片)`
                                    : ''
                                }`}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-500 truncate">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            {task.error || '下载失败'}
                          </span>
                        )}

                        {isRunning && task.speedBps && task.speedBps > 0 ? (
                          <span className="text-slate-400 font-mono">
                            {formatBytes(task.speedBps)}/s
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center gap-2 flex-wrap pt-1">
                    {isDone && (
                      <>
                        <button
                          type="button"
                          onClick={() => onPlayOffline(task)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-brand-100 hover:bg-brand-200/80 text-brand-700 border border-brand-200 text-xs font-semibold"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          离线播放
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportOrSave(task)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#f6fcf8] dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 border border-[#dff2e7] dark:border-brand-800 text-xs font-medium hover:bg-brand-50"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {onNativeIos
                            ? '分享 / 存至文件'
                            : onAndroid
                            ? '导出到手机下载'
                            : '另存视频'}
                        </button>
                      </>
                    )}

                    {isFailed && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await api.retryDownload(task.id);
                          setDownloads(res.downloads || []);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-800 text-xs font-semibold"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        重试下载
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={async () => {
                        const res = await api.deleteDownload(task.id);
                        setDownloads(res.downloads || []);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 ml-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      删除
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
