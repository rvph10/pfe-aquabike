namespace Kineline.Api.Common;

public static class ApiProblem
{
    // `code` comes from ErrorCodes and is read by the frontend; `title` is shown to the user.
    public static IResult Create(int status, string code, string title) =>
        TypedResults.Problem(
            statusCode: status,
            title: title,
            extensions: new Dictionary<string, object?> { ["code"] = code });

    // Framework errors (404, validation, crashes) get a code too, so every error has one.
    public static void AddCodeIfMissing(ProblemDetailsContext context)
    {
        var problem = context.ProblemDetails;
        if (!problem.Extensions.ContainsKey("code"))
        {
            problem.Extensions["code"] = ErrorCodes.ForStatus(problem.Status ?? context.HttpContext.Response.StatusCode);
        }
    }
}
