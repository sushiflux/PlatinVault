using Companion.Api.Endpoints;
using Companion.Api.Services;

namespace Companion.Api.Tests;

/// <summary>
/// Achievement icon URLs: the local schema builds them from file names, the remote lists (Community XML, Web API) hand out full URLs
/// that can still name a CDN host which answers 404 for newer games - then the image breaks exactly when a popup shows it.
/// </summary>
public sealed class SteamAchievementIconTests
{
    private const string Current = "https://shared.steamstatic.com/community_assets/images/apps";

    [Fact]
    public void The_local_schema_builds_urls_on_the_current_host()
    {
        Assert.Equal($"{Current}/5133900/abc123.jpg", SteamAchievementIcons.Build(5133900, "abc123.jpg"));
        Assert.Equal(string.Empty, SteamAchievementIcons.Build(5133900, ""));
        Assert.Equal(string.Empty, SteamAchievementIcons.Build(5133900, null));
        Assert.Equal(string.Empty, SteamAchievementIcons.Build(5133900, "  "));
        Assert.DoesNotContain("cloudflare", SteamAchievementIcons.BaseUrl, StringComparison.Ordinal);
    }

    [Theory]
    // The retired hosts of the remote lists (and the one the local builder used before)
    [InlineData("https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/5472080/f.jpg", $"{Current}/5472080/f.jpg")]
    [InlineData("https://cdn.fastly.steamstatic.com/steamcommunity/public/images/apps/440/f.jpg", $"{Current}/440/f.jpg")]
    [InlineData("https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/440/f.jpg", $"{Current}/440/f.jpg")]
    [InlineData("http://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/440/f.jpg", $"{Current}/440/f.jpg")]
    [InlineData("https://media.steampowered.com/steamcommunity/public/images/apps/440/f.jpg", $"{Current}/440/f.jpg")]
    [InlineData("HTTPS://CDN.CLOUDFLARE.STEAMSTATIC.COM/steamcommunity/public/images/apps/440/F.JPG", $"{Current}/440/F.JPG")]
    // A redirecting alias of the current host is shortened, a query string is kept
    [InlineData("https://shared.cloudflare.steamstatic.com/community_assets/images/apps/440/f.jpg", $"{Current}/440/f.jpg")]
    [InlineData("https://cdn.fastly.steamstatic.com/steamcommunity/public/images/apps/440/f.jpg?t=17", $"{Current}/440/f.jpg?t=17")]
    public void Retired_hosts_are_rewritten_to_the_current_one(string stored, string expected) =>
        Assert.Equal(expected, SteamAchievementIcons.Normalize(stored));

    [Theory]
    [InlineData("")]
    [InlineData("/favicon.svg")]                                                                        // the overlay test trophy: a local path
    [InlineData("color-0003")]                                                                          // not a URL
    [InlineData($"{Current}/440/f.jpg")]                                                                // already current
    [InlineData("https://example.test/steamcommunity/public/images/apps/440/f.jpg")]                    // foreign host: not ours to rewrite
    [InlineData("https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/440/header.jpg")]   // a store image, other path
    [InlineData("https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps_other/440/f.jpg")]
    public void Everything_else_is_left_alone(string value) => Assert.Equal(value, SteamAchievementIcons.Normalize(value));

    [Fact]
    public void Normalising_twice_changes_nothing_more()
    {
        var once = SteamAchievementIcons.Normalize("https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/5133900/x.jpg");
        Assert.Equal(once, SteamAchievementIcons.Normalize(once));
    }

    [Fact]
    public void A_remote_list_gets_both_of_its_icons_rewritten_and_other_fields_stay()
    {
        var old = "https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/5133900/{0}.jpg";
        var rewritten = LiveItem(string.Format(old, "color"), string.Format(old, "gray"));
        var current = LiveItem($"{Current}/5133900/color.jpg", $"{Current}/5133900/gray.jpg");
        var none = LiveItem(string.Empty, string.Empty);

        var result = SteamLiveTrackerService.NormalizeIconHosts([rewritten, current, none]);

        Assert.Equal($"{Current}/5133900/color.jpg", result[0].IconUrl);
        Assert.Equal($"{Current}/5133900/gray.jpg", result[0].IconGrayUrl);
        Assert.Equal(rewritten.ApiName, result[0].ApiName);
        Assert.Same(current, result[1]);
        Assert.Same(none, result[2]);
    }

    private static LiveAchievementItemDto LiveItem(string icon, string gray) => new(
        ApiName: "ACH_1",
        DisplayName: "First",
        Description: "d",
        OriginalDescription: null,
        IsTranslated: false,
        IconUrl: icon,
        IconGrayUrl: gray,
        Achieved: true,
        UnlockTime: null,
        GlobalPercent: 10,
        RarityTier: "Silver",
        RarityLabel: "Selten",
        IsHidden: false,
        UserNote: string.Empty);
}
