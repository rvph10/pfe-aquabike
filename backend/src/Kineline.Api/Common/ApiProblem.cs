namespace Kineline.Api.Common;

public static class ApiProblem
{
    // `code` is stable and read by the frontend; `title` is for humans.
    public static IResult Create(int status, string code, string title) =>
        TypedResults.Problem(
            statusCode: status,
            title: title,
            extensions: new Dictionary<string, object?> { ["code"] = code });
}
