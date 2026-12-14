using Companion.Api.Data;
using Companion.Api.Settings;
using Microsoft.EntityFrameworkCore;

namespace Companion.Api.Services;

/// <summary>
/// The one place that decides whether the running Steam game gets live unlock detection and trophy pop-ups (user decision 2026-12-14,
/// setting "live.popup_scope"): "all" = every running game (any AppID &gt; 0, in the vault or not), "vault" = only games that have a
/// row in the vault (the star <c>IsFavorite</c> does not matter). Used by both <see cref="SteamMonitorWorker"/> and
/// <see cref="BridgeIngestService"/>, so the two sources can never disagree.
/// The decision is cached for <see cref="Refresh"/>: the worker asks every 350 ms and the bridge every few seconds. A changed setting
/// (or a newly added vault game) therefore takes effect within that time.
/// </summary>
public sealed class LiveTrackingGate(IServiceScopeFactory scopeFactory, TimeProvider? clock = null)
{
    public static readonly TimeSpan Refresh = TimeSpan.FromSeconds(5);

    private readonly TimeProvider _clock = clock ?? TimeProvider.System;
    private readonly SemaphoreSlim _loadLock = new(1, 1);
    private Snapshot? _snapshot;

    private sealed record Snapshot(DateTimeOffset LoadedAt, bool All, HashSet<int> VaultAppIds);

    /// <summary>True when unlocks of this game are detected and announced under the current scope. AppID 0 (no game) is never tracked.</summary>
    public async Task<bool> IsTrackedAsync(uint appId, CancellationToken ct)
    {
        if (appId == 0)
        {
            return false;
        }

        var snapshot = await GetSnapshotAsync(ct);
        return snapshot.All || (appId <= int.MaxValue && snapshot.VaultAppIds.Contains((int)appId));
    }

    private async Task<Snapshot> GetSnapshotAsync(CancellationToken ct)
    {
        if (_snapshot is { } fresh && _clock.GetUtcNow() - fresh.LoadedAt < Refresh)
        {
            return fresh;
        }

        await _loadLock.WaitAsync(ct);
        try
        {
            // Another caller may have reloaded while this one waited
            if (_snapshot is { } again && _clock.GetUtcNow() - again.LoadedAt < Refresh)
            {
                return again;
            }

            await using var scope = scopeFactory.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<CompanionDbContext>();
            var all = await SettingsStore.ReadPopupScopeAsync(db, ct) == SettingsStore.PopupScopeAll;

            // In "all" mode the vault does not matter, so the list is not read at all
            HashSet<int> vault = all
                ? []
                : [.. await db.Games.AsNoTracking().Where(g => g.SteamAppId != null).Select(g => g.SteamAppId!.Value).ToListAsync(ct)];

            _snapshot = new Snapshot(_clock.GetUtcNow(), all, vault);
            return _snapshot;
        }
        finally
        {
            _loadLock.Release();
        }
    }
}
