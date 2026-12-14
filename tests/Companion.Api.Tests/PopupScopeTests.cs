using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Companion.Api.Data;
using Companion.Api.Endpoints;
using Companion.Api.Hubs;
using Companion.Api.Services;
using Companion.Api.Settings;
using PlatinVault.SteamLocal;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace Companion.Api.Tests;

/// <summary>
/// Setting "live.popup_scope" (user decision 2026-12-14): "all" (default, also when no row exists) = every running Steam game gets live
/// unlock detection and pop-ups, "vault" = only games that have a Games row. The setting round trip, the shared gate (<see cref="LiveTrackingGate"/>)
/// and both consumers of it: the bridge ingest and the local monitor worker, for a game that is in the vault and one that is not.
/// </summary>
public sealed class PopupScopeTests
{
    private const uint OutsideApp = 777001;
    private const uint VaultApp = 777002;

    // ---- setting -----------------------------------------------------------------------------------------------------------------

    [Theory]
    [InlineData("all", "all")]
    [InlineData("vault", "vault")]
    [InlineData(" Vault ", "vault")]
    [InlineData("ALL", "all")]
    public void Known_scopes_are_accepted_in_any_case_and_trimmed(string submitted, string expected)
    {
        Assert.Equal(expected, SettingsStore.NormalizePopupScope(submitted));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("  ")]
    [InlineData("favorites")]
    [InlineData("all;vault")]
    public void Unknown_scopes_are_not_accepted(string? value)
    {
        Assert.Null(SettingsStore.NormalizePopupScope(value));
        Assert.Equal(["all", "vault"], SettingsStore.PopupScopes);
        Assert.Equal("all", SettingsStore.DefaultPopupScope);
        Assert.Equal("live.popup_scope", SettingsStore.KeyPopupScope);
    }

    [Fact]
    public async Task An_unknown_scope_is_rejected_with_a_message_in_both_languages_before_anything_is_written()
    {
        var store = new SettingsStore(null!, null!);
        var request = new UpdateSettingsRequest(null, null, null, null, null, null, null, null, null, null, null,
            null, false, null, false, null, false, null, false, PopupScope: "favorites");

        var error = await Assert.ThrowsAsync<SettingsValidationException>(() => store.UpdateAsync(request));

        Assert.Contains("\"favorites\"", error.Text.De);
        Assert.Contains("\"vault\"", error.Text.De);
        Assert.Contains("is unknown", error.Text.En);
    }

    [Fact]
    public async Task The_stored_scope_reads_as_all_when_missing_or_hand_edited()
    {
        using var scratch = new SqliteScratch();
        await using var db = await scratch.MigratedAsync();
        // An installation from before the setting existed has no row
        Assert.Equal("all", await SettingsStore.ReadPopupScopeAsync(db));

        db.AppSettings.Add(new AppSettingEntity { Key = SettingsStore.KeyPopupScope, Value = "vault", UpdatedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync();
        Assert.Equal("vault", await SettingsStore.ReadPopupScopeAsync(db));

        var row = await db.AppSettings.FirstAsync(x => x.Key == SettingsStore.KeyPopupScope);
        row.Value = "sideways";
        await db.SaveChangesAsync();
        Assert.Equal("all", await SettingsStore.ReadPopupScopeAsync(db));
    }

    [Fact]
    public async Task The_endpoint_defaults_to_all_saves_vault_keeps_it_on_null_and_refuses_unknown_values()
    {
        await using var server = await TestServer.StartAsync(null, _ => { });
        server.Client.DefaultRequestHeaders.Add("X-Requested-With", "PlatinVault");

        static string Read(string body) => JsonDocument.Parse(body).RootElement.GetProperty("popupScope").GetString()!;

        Assert.Equal("all", Read(await server.Client.GetStringAsync("/api/settings")));

        var ok = await server.Client.SendAsync(Put(new { popupScope = " Vault " }));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.Equal("vault", Read(await ok.Content.ReadAsStringAsync()));
        Assert.Equal("vault", Read(await server.Client.GetStringAsync("/api/settings")));

        // Explicit null and an omitted field both keep the stored value
        var explicitNull = await server.Client.SendAsync(Put(new { popupScope = (string?)null, playSounds = false }));
        Assert.Equal("vault", Read(await explicitNull.Content.ReadAsStringAsync()));
        var omitted = await server.Client.SendAsync(Put(new { playSounds = true }));
        Assert.Equal("vault", Read(await omitted.Content.ReadAsStringAsync()));

        var bad = await server.Client.SendAsync(Put(new { popupScope = "favorites" }, "en"));
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Contains("is unknown", await bad.Content.ReadAsStringAsync());
        Assert.Equal("vault", Read(await server.Client.GetStringAsync("/api/settings")));

        var back = await server.Client.SendAsync(Put(new { popupScope = "all" }));
        Assert.Equal("all", Read(await back.Content.ReadAsStringAsync()));
    }

    // ---- the gate ----------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task The_gate_tracks_every_running_game_in_all_mode_and_only_vault_games_in_vault_mode()
    {
        using var scratch = new SqliteScratch();
        await using (var seed = await scratch.MigratedAsync())
        {
            // The star must not matter: an unstarred game keeps its row and stays tracked
            seed.Games.Add(new GameEntity { Id = Guid.NewGuid(), Slug = "in-vault", Title = "In vault", SteamAppId = (int)VaultApp, IsFavorite = false });
            seed.Games.Add(new GameEntity { Id = Guid.NewGuid(), Slug = "by-hand", Title = "By hand" });
            await seed.SaveChangesAsync();
        }
        var gate = Gate(scratch, new ManualClock(Fakes.Start));

        // No setting row = "all"
        Assert.True(await gate.IsTrackedAsync(OutsideApp, default));
        Assert.True(await gate.IsTrackedAsync(VaultApp, default));
        Assert.False(await gate.IsTrackedAsync(0, default));
    }

    [Fact]
    public async Task The_gate_in_vault_mode_follows_the_vault_list_and_a_changed_setting_takes_effect_within_the_refresh_time()
    {
        using var scratch = new SqliteScratch();
        var clock = new ManualClock(Fakes.Start);
        await using var db = await scratch.MigratedAsync();
        db.Games.Add(new GameEntity { Id = Guid.NewGuid(), Slug = "in-vault", Title = "In vault", SteamAppId = (int)VaultApp, IsFavorite = false });
        db.AppSettings.Add(new AppSettingEntity { Key = SettingsStore.KeyPopupScope, Value = "vault", UpdatedAt = DateTimeOffset.UtcNow });
        await db.SaveChangesAsync();
        var gate = Gate(scratch, clock);

        Assert.True(await gate.IsTrackedAsync(VaultApp, default));
        Assert.False(await gate.IsTrackedAsync(OutsideApp, default));
        Assert.False(await gate.IsTrackedAsync(0, default));

        // Settings change: still the cached answer inside the refresh time ...
        (await db.AppSettings.FirstAsync(x => x.Key == SettingsStore.KeyPopupScope)).Value = "all";
        await db.SaveChangesAsync();
        clock.Advance(LiveTrackingGate.Refresh - TimeSpan.FromMilliseconds(1));
        Assert.False(await gate.IsTrackedAsync(OutsideApp, default));

        // ... and effective right after it
        clock.Advance(TimeSpan.FromMilliseconds(1));
        Assert.True(await gate.IsTrackedAsync(OutsideApp, default));

        // A game added to the vault later is picked up by the same refresh
        (await db.AppSettings.FirstAsync(x => x.Key == SettingsStore.KeyPopupScope)).Value = "vault";
        db.Games.Add(new GameEntity { Id = Guid.NewGuid(), Slug = "later", Title = "Later", SteamAppId = (int)OutsideApp });
        await db.SaveChangesAsync();
        clock.Advance(LiveTrackingGate.Refresh);
        Assert.True(await gate.IsTrackedAsync(OutsideApp, default));
    }

    // ---- bridge ------------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task The_bridge_announces_an_unlock_of_a_game_outside_the_vault_in_all_mode_and_creates_no_game()
    {
        var (server, hub) = await StartAsync(new ManualClock(Fakes.Start));
        await using var _ = server;
        var ingest = server.Services.GetRequiredService<BridgeIngestService>();

        await ingest.IngestAsync(OutsideApp, "Outside Game", null, [Ach("A1", false), Ach("A2", false)], default);
        await ingest.IngestAsync(OutsideApp, "Outside Game", null, [Ach("A1", true), Ach("A2", false)], default);

        var unlock = Assert.Single(hub.Sent, s => s.Method == "AchievementUnlocked");
        Assert.Equal("A1", ((LiveAchievementItemDto)unlock.Args[0]!).ApiName);
        Assert.Equal("Outside Game", ((LiveEventMeta)unlock.Args[1]!).GameName);
        Assert.Contains(hub.Sent, s => s.Method == "GameChanged");

        // Nothing was created in the vault, and the only trace in the database is the single watermark row of the game
        await using var scope = server.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<CompanionDbContext>();
        Assert.Empty(await db.Games.ToListAsync());
        Assert.Equal([UnlockWatermarkStore.KeyPrefix + OutsideApp], await db.AppSettings.Where(x => x.Key.StartsWith(UnlockWatermarkStore.KeyPrefix)).Select(x => x.Key).ToListAsync());

        // The live page still answers for a running game that is not in the vault (bridge list, no guide, no vault side effects)
        var live = await server.Client.GetFromJsonAsync<JsonElement>($"/api/live/achievements?appId={OutsideApp}");
        Assert.Equal(2, live.GetProperty("totalCount").GetInt32());
        Assert.Equal(1, live.GetProperty("achievedCount").GetInt32());
        Assert.Equal(JsonValueKind.Null, live.GetProperty("game").GetProperty("linkedGuideSlug").ValueKind);
        Assert.Empty(await db.Games.ToListAsync());
    }

    [Fact]
    public async Task The_bridge_stays_silent_for_a_game_outside_the_vault_in_vault_mode_but_still_announces_a_vault_game()
    {
        var clock = new ManualClock(Fakes.Start);
        var (server, hub) = await StartAsync(clock);
        await using var _ = server;
        var ingest = server.Services.GetRequiredService<BridgeIngestService>();
        await using (var scope = server.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CompanionDbContext>();
            // An unstarred vault game
            db.Games.Add(new GameEntity { Id = Guid.NewGuid(), Slug = "in-vault", Title = "In vault", SteamAppId = (int)VaultApp, IsFavorite = false });
            await db.SaveChangesAsync();
        }
        var put = await server.Client.SendAsync(Put(new { popupScope = "vault" }));
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);
        clock.Advance(LiveTrackingGate.Refresh);

        await ingest.IngestAsync(OutsideApp, "Outside Game", null, [Ach("A1", false)], default);
        await ingest.IngestAsync(OutsideApp, "Outside Game", null, [Ach("A1", true)], default);
        Assert.DoesNotContain(hub.Sent, s => s.Method is "AchievementUnlocked" or "PlatinumUnlocked" or "GameChanged");
        await using (var scope = server.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<CompanionDbContext>();
            Assert.Empty(await db.AppSettings.Where(x => x.Key.StartsWith(UnlockWatermarkStore.KeyPrefix)).ToListAsync());
        }

        await ingest.IngestAsync(VaultApp, "In vault", null, [Ach("B1", false), Ach("B2", false)], default);
        await ingest.IngestAsync(VaultApp, "In vault", null, [Ach("B1", true), Ach("B2", false)], default);
        var unlock = Assert.Single(hub.Sent, s => s.Method == "AchievementUnlocked");
        Assert.Equal("B1", ((LiveAchievementItemDto)unlock.Args[0]!).ApiName);

        // Back to "all" within the refresh time: the outside game is announced again (a new baseline first, no replay of A1)
        Assert.Equal(HttpStatusCode.OK, (await server.Client.SendAsync(Put(new { popupScope = "all" }))).StatusCode);
        clock.Advance(LiveTrackingGate.Refresh);
        await ingest.IngestAsync(OutsideApp, "Outside Game", null, [Ach("A1", true), Ach("A2", false)], default);
        await ingest.IngestAsync(OutsideApp, "Outside Game", null, [Ach("A1", true), Ach("A2", true)], default);
        Assert.Contains(hub.Sent, s => s.Method == "AchievementUnlocked" && ((LiveAchievementItemDto)s.Args[0]!).ApiName == "A2");
        Assert.DoesNotContain(hub.Sent, s => s.Method == "AchievementUnlocked" && ((LiveAchievementItemDto)s.Args[0]!).ApiName == "A1");
        Assert.Contains(hub.Sent, s => s.Method == "PlatinumUnlocked");
    }

    // ---- local monitor worker ----------------------------------------------------------------------------------------------------

    [Theory]
    [InlineData("all", OutsideApp, true)]
    [InlineData("all", VaultApp, true)]
    [InlineData("vault", OutsideApp, false)]
    [InlineData("vault", VaultApp, true)]
    public async Task The_worker_follows_the_scope_for_the_running_game(string scope, uint appId, bool expectedTracked)
    {
        var (server, hub) = await StartAsync(new ManualClock(Fakes.Start));
        await using var _ = server;
        await using (var s = server.Services.CreateAsyncScope())
        {
            var db = s.ServiceProvider.GetRequiredService<CompanionDbContext>();
            db.Games.Add(new GameEntity { Id = Guid.NewGuid(), Slug = "in-vault", Title = "In vault", SteamAppId = (int)VaultApp, IsFavorite = false });
            db.AppSettings.Add(new AppSettingEntity { Key = SettingsStore.KeyPopupScope, Value = scope, UpdatedAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync();
        }

        // The running game comes from a fresh bridge report (StartAsync gives the server a Steam source that never has a game running)
        var tracker = server.Services.GetRequiredService<SteamLiveTrackerService>();
        tracker.RecordBridgeState(new BridgeSnapshot(appId, "Some Game", null, [new BridgeAchievement("A1", false, null)], DateTimeOffset.UtcNow));
        Assert.Equal(appId, tracker.GetRunningAppId());

        var worker = new SteamMonitorWorker(
            tracker,
            server.Services.GetRequiredService<LiveTrackingGate>(),
            hub,
            server.Services.GetRequiredService<LiveAnnouncer>(),
            server.Services.GetRequiredService<UnlockWatermarkStore>(),
            NullLogger<SteamMonitorWorker>.Instance);
        await worker.CheckAndBroadcastAsync();

        // A tracked game gets its start announced ("GameChanged"); an untracked one is ignored completely
        Assert.Equal(expectedTracked, hub.Sent.Any(m => m.Method == "GameChanged"));

        // RunningGameTracked keeps meaning "in the vault", whatever the scope is
        var status = await tracker.GetStatusAsync();
        Assert.Equal(appId, status.RunningAppId);
        Assert.Equal(appId == VaultApp, status.RunningGameTracked);
        Assert.Equal(appId == VaultApp ? "in-vault" : null, status.RunningGameSlug);
    }

    // ---- abuse limits ------------------------------------------------------------------------------------------------------------

    [Fact]
    public async Task Game_info_cache_stays_bounded_when_a_bridge_reports_many_different_games()
    {
        var (server, _) = await StartAsync(new ManualClock(Fakes.Start));
        await using var _ = server;
        var tracker = server.Services.GetRequiredService<SteamLiveTrackerService>();

        for (uint appId = 1; appId <= SteamLiveTrackerService.MaxGameInfoCacheEntries + 100; appId++)
        {
            await tracker.GetGameInfoAsync(appId, string.Empty, null, default, "en");
        }

        Assert.True(tracker.GameInfoCacheCount <= SteamLiveTrackerService.MaxGameInfoCacheEntries);
    }

    // ---- helpers -----------------------------------------------------------------------------------------------------------------

    private static BridgeAchievement Ach(string name, bool achieved) => new(name, achieved, achieved ? DateTime.Now : null);

    private static HttpRequestMessage Put(object body, string? language = null)
    {
        var request = new HttpRequestMessage(HttpMethod.Put, "/api/settings") { Content = JsonContent.Create(body) };
        if (language is not null) request.Headers.AcceptLanguage.ParseAdd(language);
        return request;
    }

    private static LiveTrackingGate Gate(SqliteScratch scratch, TimeProvider clock) =>
        new(new ServiceCollection().AddScoped(_ => scratch.Context()).BuildServiceProvider().GetRequiredService<IServiceScopeFactory>(), clock);

    private static async Task<(TestServer Server, RecordingHub Hub)> StartAsync(ManualClock clock)
    {
        var hub = new RecordingHub();
        var server = await TestServer.StartAsync(null, b =>
        {
            b.Services.AddSingleton<IHubContext<AchievementHub>>(hub);
            // Steam is never asked: every request gets a 404 (store details, community XML, worldwide shares)
            b.Services.AddSingleton<IHttpClientFactory>(new NotFoundFactory());
            // The running game is never read from the registry of the computer that runs the tests
            b.Services.AddSingleton(new SteamLocalStatsService(NullLogger<SteamLocalStatsService>.Instance, null, NoRunningGameSource.Instance));
            b.Services.AddSingleton(sp => new LiveTrackingGate(sp.GetRequiredService<IServiceScopeFactory>(), clock));
        });
        server.Client.DefaultRequestHeaders.Add("X-Requested-With", "PlatinVault");
        return (server, hub);
    }

    private sealed class NotFoundFactory : HttpMessageHandler, IHttpClientFactory
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.NotFound));

        public HttpClient CreateClient(string name) => new(this, disposeHandler: false);
    }

    private sealed class RecordingHub : IHubContext<AchievementHub>, IClientProxy
    {
        private readonly List<(string Method, object?[] Args)> _sent = [];

        public List<(string Method, object?[] Args)> Sent
        {
            get { lock (_sent) return [.. _sent]; }
        }

        public IHubClients Clients => new AllClients(this);

        public IGroupManager Groups => throw new NotSupportedException();

        public Task SendCoreAsync(string method, object?[] args, CancellationToken cancellationToken = default)
        {
            lock (_sent) _sent.Add((method, args));
            return Task.CompletedTask;
        }
    }

    private sealed class AllClients(IClientProxy proxy) : IHubClients
    {
        public IClientProxy All => proxy;
        public IClientProxy AllExcept(IReadOnlyList<string> excludedConnectionIds) => proxy;
        public IClientProxy Client(string connectionId) => proxy;
        public IClientProxy Clients(IReadOnlyList<string> connectionIds) => proxy;
        public IClientProxy Group(string groupName) => proxy;
        public IClientProxy GroupExcept(string groupName, IReadOnlyList<string> excludedConnectionIds) => proxy;
        public IClientProxy Groups(IReadOnlyList<string> groupNames) => proxy;
        public IClientProxy User(string userId) => proxy;
        public IClientProxy Users(IReadOnlyList<string> userIds) => proxy;
    }
}
