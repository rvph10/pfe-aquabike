using Kineline.Api.Features.Auth;
using Microsoft.Extensions.DependencyInjection;

namespace Kineline.Api.Tests;

[Collection(nameof(ApiCollection))]
public class LoginCodeTests(ApiFactory factory)
{
    private readonly string _email = $"{Guid.NewGuid():N}@example.com";

    private async Task<T> WithCodes<T>(Func<LoginCodeService, Task<T>> action)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await action(scope.ServiceProvider.GetRequiredService<LoginCodeService>());
    }

    private Task<CodeCheck> Check(string code) => WithCodes(codes => codes.CheckAsync(_email, code, CancellationToken.None));

    private async Task<string> SendCode()
    {
        Assert.True(await WithCodes(codes => codes.SendAsync(_email, CancellationToken.None)));
        return await factory.Emails.NextCodeAsync(_email);
    }

    [Fact]
    public async Task Code_works_once()
    {
        var code = await SendCode();

        Assert.Equal(CodeCheck.Valid, await Check(code));
        Assert.Equal(CodeCheck.Expired, await Check(code));
    }

    [Fact]
    public async Task Code_is_blocked_after_five_wrong_attempts()
    {
        var code = await SendCode();
        var wrong = code == "000000" ? "111111" : "000000";

        for (var i = 0; i < LoginCodeService.MaxAttempts - 1; i++)
        {
            Assert.Equal(CodeCheck.Invalid, await Check(wrong));
        }
        Assert.Equal(CodeCheck.Invalid, await Check(wrong));
        Assert.Equal(CodeCheck.Expired, await Check(code));
    }

    [Fact]
    public async Task Code_expires_after_ten_minutes()
    {
        var code = await SendCode();

        factory.Clock.Advance(LoginCodeService.Lifetime);

        Assert.Equal(CodeCheck.Expired, await Check(code));
    }

    [Fact]
    public async Task New_code_replaces_the_previous_one()
    {
        var first = await SendCode();
        var second = await SendCode();

        if (first != second)
        {
            Assert.Equal(CodeCheck.Invalid, await Check(first));
        }
        Assert.Equal(CodeCheck.Valid, await Check(second));
    }

    [Fact]
    public async Task Codes_per_email_are_limited()
    {
        for (var i = 0; i < LoginCodeService.MaxCodesPerWindow; i++)
        {
            await SendCode();
        }

        Assert.False(await WithCodes(codes => codes.SendAsync(_email, CancellationToken.None)));

        factory.Clock.Advance(LoginCodeService.Window);
        Assert.True(await WithCodes(codes => codes.SendAsync(_email, CancellationToken.None)));
    }

    [Fact]
    public async Task Parallel_guesses_never_exceed_the_attempt_limit()
    {
        var code = await SendCode();
        var wrong = code == "000000" ? "111111" : "000000";

        var results = await Task.WhenAll(Enumerable.Range(0, 30).Select(_ => Check(wrong)));

        Assert.Equal(LoginCodeService.MaxAttempts, results.Count(r => r == CodeCheck.Invalid));
        Assert.Equal(CodeCheck.Expired, await Check(code));
    }
}
