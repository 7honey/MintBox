import {
  DanmakuItem,
  FavoriteItem,
  RecommendationPost,
  SyncMergeStats,
  SyncSnapshot,
  UserProfile,
  VideoSourceRule,
  WatchHistoryItem,
} from './types';

function normKey(profileId: string, title: string): string {
  return `${profileId || 'owner'}::${(title || '').trim().toLowerCase()}`;
}

export function mergeSyncSnapshots(
  local: SyncSnapshot,
  remote: Partial<SyncSnapshot>
): { merged: SyncSnapshot; stats: SyncMergeStats } {
  // 1. Merge Profiles by id
  const profileMap = new Map<string, UserProfile>();
  for (const p of local.profiles || []) {
    if (p?.id) profileMap.set(p.id, p);
  }
  for (const p of remote.profiles || []) {
    if (p?.id && !profileMap.has(p.id)) {
      profileMap.set(p.id, p);
    }
  }
  const profiles = Array.from(profileMap.values());

  // 2. Merge Favorites by (profileId, title), keeping latest addedAt
  const favMap = new Map<string, FavoriteItem>();
  for (const f of local.favorites || []) {
    if (!f?.title) continue;
    favMap.set(normKey(f.profileId, f.title), f);
  }
  for (const f of remote.favorites || []) {
    if (!f?.title) continue;
    const k = normKey(f.profileId, f.title);
    const ex = favMap.get(k);
    if (!ex || (f.addedAt || '') > (ex.addedAt || '')) {
      favMap.set(k, f);
    }
  }
  const favorites = Array.from(favMap.values()).sort((a, b) =>
    (b.addedAt || '').localeCompare(a.addedAt || '')
  );

  // 3. Merge Watch History by (profileId, title), keeping whichever device watched more recently!
  const histMap = new Map<string, WatchHistoryItem>();
  for (const h of local.history || []) {
    if (!h?.title) continue;
    histMap.set(normKey(h.profileId, h.title), h);
  }
  for (const h of remote.history || []) {
    if (!h?.title) continue;
    const k = normKey(h.profileId, h.title);
    const ex = histMap.get(k);
    if (!ex || (h.updatedAt || '') > (ex.updatedAt || '')) {
      histMap.set(k, h);
    }
  }
  const history = Array.from(histMap.values())
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .slice(0, 500);

  // 4. Merge Video Sources & Kazumi Rules by id and endpoint signature
  const sourceMap = new Map<string, VideoSourceRule>();
  const endpointSeen = new Set<string>();
  const sigOf = (s: VideoSourceRule) =>
    s.engine === 'kazumi_rule'
      ? `kz:${(s.kazumi?.searchURL || s.kazumi?.baseURL || s.id).trim()}`
      : `cms:${(s.apiUrl || s.id).trim().replace(/\/+$/, '')}`;

  for (const s of local.sources || []) {
    if (!s?.id) continue;
    sourceMap.set(s.id, s);
    endpointSeen.add(sigOf(s));
  }
  for (const s of remote.sources || []) {
    if (!s?.id) continue;
    const sig = sigOf(s);
    if (!sourceMap.has(s.id) && !endpointSeen.has(sig)) {
      sourceMap.set(s.id, s);
      endpointSeen.add(sig);
    }
  }
  const sources = Array.from(sourceMap.values()).sort(
    (a, b) => (b.priority || 0) - (a.priority || 0)
  );

  // 5. Merge Recommendations by id (union likes)
  const recMap = new Map<string, RecommendationPost>();
  for (const r of local.recommendations || []) {
    if (r?.id) recMap.set(r.id, r);
  }
  for (const r of remote.recommendations || []) {
    if (!r?.id) continue;
    const ex = recMap.get(r.id);
    if (!ex) {
      recMap.set(r.id, r);
    } else {
      ex.likes = Array.from(new Set([...(ex.likes || []), ...(r.likes || [])]));
    }
  }
  const recommendations = Array.from(recMap.values()).sort((a, b) =>
    (b.createdAt || '').localeCompare(a.createdAt || '')
  );

  // 6. Merge Danmaku by id
  const dmMap = new Map<string, DanmakuItem>();
  for (const d of local.danmaku || []) {
    if (d?.id) dmMap.set(d.id, d);
  }
  for (const d of remote.danmaku || []) {
    if (d?.id && !dmMap.has(d.id)) {
      dmMap.set(d.id, d);
    }
  }
  const danmaku = Array.from(dmMap.values()).slice(-5000);

  const syncedAt = new Date().toISOString();
  const merged: SyncSnapshot = {
    version: '1.1.0',
    exportedAt: syncedAt,
    profiles,
    favorites,
    history,
    sources,
    recommendations,
    danmaku,
  };

  return {
    merged,
    stats: {
      favoritesTotal: favorites.length,
      historyTotal: history.length,
      sourcesTotal: sources.length,
      profilesTotal: profiles.length,
      syncedAt,
    },
  };
}
