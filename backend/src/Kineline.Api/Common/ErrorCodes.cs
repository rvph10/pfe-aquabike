namespace Kineline.Api.Common;

// One flat snake_case list, mirrored by `ErrorCode` in frontend/src/api/client.ts.
public static class ErrorCodes
{
    public const string ValidationFailed = "validation_failed";
    public const string Unauthorized = "unauthorized";
    public const string Forbidden = "forbidden";
    public const string NotFound = "not_found";
    public const string RateLimited = "rate_limited";
    public const string ServerError = "server_error";
    public const string DatabaseUnavailable = "database_unavailable";
    public const string RequestFailed = "request_failed";
    public const string CodeInvalid = "code_invalid";
    public const string CodeExpired = "code_expired";
    public const string AccountDisabled = "account_disabled";
    public const string SuspensionOverlap = "suspension_overlap";
    public const string ProfileLocked = "profile_locked";
    public const string SessionClosed = "session_closed";
    public const string ClosureStarted = "closure_started";
    public const string SessionFull = "session_full";
    public const string AlreadyBooked = "already_booked";
    public const string NoCredit = "no_credit";
    public const string CancellationClosed = "cancellation_closed";
    public const string EmailTaken = "email_taken";
    public const string FormulaUnavailable = "formula_unavailable";
    public const string FormulaSold = "formula_sold";
    public const string FormulaOnSale = "formula_on_sale";
    public const string TrialAlreadyUsed = "trial_already_used";
    public const string NameTaken = "name_taken";
    public const string SlotTaken = "slot_taken";
    public const string ActivityIncomplete = "activity_incomplete";
    public const string AlreadyWaiting = "already_waiting";
    public const string SessionNotFull = "session_not_full";
    public const string OfferClosed = "offer_closed";
    public const string SuspensionDecided = "suspension_decided";
    public const string CardNotStarted = "card_not_started";

    public static string ForStatus(int status) => status switch
    {
        StatusCodes.Status400BadRequest => ValidationFailed,
        StatusCodes.Status401Unauthorized => Unauthorized,
        StatusCodes.Status403Forbidden => Forbidden,
        StatusCodes.Status404NotFound => NotFound,
        StatusCodes.Status429TooManyRequests => RateLimited,
        >= 500 => ServerError,
        _ => RequestFailed,
    };
}
