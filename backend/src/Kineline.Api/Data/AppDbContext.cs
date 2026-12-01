using Microsoft.EntityFrameworkCore;

namespace Kineline.Api.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
}
