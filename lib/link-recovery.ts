type RemoteLinkSession = {
  link_session_id: string;
  finished_at?: string | null;
  results?: { item_add_results: { public_token: string }[] } | null;
  on_success?: { public_token: string } | null;
};

// Only server-confirmed completed sessions can be recovered. Token values stay in memory.
export function completedLinkResults(sessions: RemoteLinkSession[]) {
  const seen = new Set<string>();
  const results: { publicToken: string; linkSessionId: string }[] = [];
  for (const session of sessions) {
    if (!session.finished_at) continue;
    const tokens = [
      ...(session.results?.item_add_results ?? []).map(
        (item) => item.public_token,
      ),
      ...(session.on_success?.public_token
        ? [session.on_success.public_token]
        : []),
    ];
    for (const token of tokens) {
      if (!token || seen.has(token)) continue;
      seen.add(token);
      results.push({
        publicToken: token,
        linkSessionId: session.link_session_id,
      });
    }
  }
  return results;
}
