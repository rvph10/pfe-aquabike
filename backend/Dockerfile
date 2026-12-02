FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY src/Kineline.Api/Kineline.Api.csproj src/Kineline.Api/
RUN dotnet restore src/Kineline.Api
COPY src/ src/
RUN dotnet publish src/Kineline.Api -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
# Owned by the app user so the uploads volume mounted here is writable.
RUN mkdir /app/uploads && chown $APP_UID /app/uploads
USER $APP_UID
ENTRYPOINT ["dotnet", "Kineline.Api.dll"]
