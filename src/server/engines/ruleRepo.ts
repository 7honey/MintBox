import {
  compareRuleVersions,
  convertCommunityRuleToSource,
  DEFAULT_RULE_REPO_MIRRORS,
  isCommunityRuleObject,
  normalizeRepoBaseUrl,
} from '../../shared/ruleEngineUtils';
import {
  KazumiRuleSchema,
  RepoRuleEntry,
  VideoSourceRule,
} from '../../shared/types';
import { fetchJson } from './httpClient';

async function fetchFromMirrors<T>(
  relativePath: string,
  customRepoUrl?: string,
  cacheTtlMs = 5 * 60 * 1000
): Promise<{ data: T; repoBaseUrl: string }> {
  const customBase = normalizeRepoBaseUrl(customRepoUrl);
  const bases = customBase
    ? [customBase]
    : DEFAULT_RULE_REPO_MIRRORS;

  let lastErr: any = null;
  for (const base of bases) {
    const targetUrl = `${base}${relativePath.replace(/^\/+/, '')}`;
    try {
      const data = await fetchJson<T>(targetUrl, {
        headers: { Accept: 'application/json' },
        timeoutMs: 6000,
        cacheTtlMs,
      });
      return { data, repoBaseUrl: base };
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    lastErr?.message || '无法连接在线规则仓库，请检查网络或尝试自定义镜像地址'
  );
}

export async function fetchRuleRepositoryIndex(
  installedSources: VideoSourceRule[],
  customRepoUrl?: string
): Promise<{ repoBaseUrl: string; items: RepoRuleEntry[] }> {
  const { data, repoBaseUrl } = await fetchFromMirrors<any[]>(
    'index.json',
    customRepoUrl,
    3 * 60 * 1000
  );

  if (!Array.isArray(data)) {
    throw new Error('规则仓库 index.json 格式异常');
  }

  const items: RepoRuleEntry[] = data
    .filter((it) => it && typeof it.name === 'string')
    .map((it) => {
      const rName = String(it.name).trim();
      const matched = installedSources.find(
        (s) =>
          s.engine === 'kazumi_rule' &&
          (s.repoRuleName?.toLowerCase() === rName.toLowerCase() ||
            s.kazumi?.name?.toLowerCase() === rName.toLowerCase())
      );
      const installedVersion =
        matched?.ruleVersion || matched?.kazumi?.version || undefined;
      const remoteVersion = String(it.version || '1.0');
      const hasUpdate = Boolean(
        matched && compareRuleVersions(remoteVersion, installedVersion) > 0
      );

      return {
        name: rName,
        version: remoteVersion,
        useNativePlayer: Boolean(it.useNativePlayer ?? true),
        antiCrawlerEnabled: Boolean(it.antiCrawlerEnabled),
        author: String(it.author || ''),
        lastUpdate: Number(it.lastUpdate) || undefined,
        installed: Boolean(matched),
        installedVersion,
        hasUpdate,
      };
    });

  return { repoBaseUrl, items };
}

export async function fetchSingleRepoRule(
  ruleName: string,
  customRepoUrl?: string
): Promise<VideoSourceRule> {
  const cleanName = ruleName.trim().replace(/\.json$/i, '');
  const { data } = await fetchFromMirrors<KazumiRuleSchema>(
    `${encodeURIComponent(cleanName)}.json`,
    customRepoUrl,
    2 * 60 * 1000
  );
  if (!isCommunityRuleObject(data)) {
    throw new Error(`规则 ${cleanName} 缺少必要的解析配置字段`);
  }
  return convertCommunityRuleToSource(data, cleanName);
}

export async function fetchRemoteRuleUrl(
  jsonUrl: string
): Promise<VideoSourceRule[]> {
  const data = await fetchJson<any>(jsonUrl.trim(), {
    headers: { Accept: 'application/json' },
    timeoutMs: 7000,
  });

  if (Array.isArray(data)) {
    // Could be an array of rule JSONs OR a repository index.json!
    const directRules = data
      .filter((it) => isCommunityRuleObject(it))
      .map((it) => convertCommunityRuleToSource(it, it.name));
    if (directRules.length > 0) return directRules;
  }

  if (isCommunityRuleObject(data)) {
    return [convertCommunityRuleToSource(data, data.name)];
  }

  throw new Error('该远程 JSON 链接不是有效的规则配置文件');
}
