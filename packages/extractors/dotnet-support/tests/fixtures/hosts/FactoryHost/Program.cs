using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace FactoryHost;

public sealed class Started : IHostedService
{
    public Task StartAsync(CancellationToken cancellationToken)
    {
        File.WriteAllText("started.txt", "The host must never start.");
        return Task.CompletedTask;
    }
    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}

public sealed class Note
{
    public int Id { get; set; }
    public string Text { get; set; } = "";
}

public sealed class Tag
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
}

public sealed class NotesContext(DbContextOptions<NotesContext> options) : DbContext(options)
{
    protected override void OnModelCreating(ModelBuilder model) => model.Entity<Note>().ToTable("notes");
}

public sealed class TagsContext(DbContextOptions<TagsContext> options) : DbContext(options)
{
    protected override void OnModelCreating(ModelBuilder model) => model.Entity<Tag>().ToTable("tags");
}

public static class Program
{
    public static void Main(string[] args) => CreateHostBuilder(args).Build().Run();

    // Each context only through a factory, as a GraphQL server's resolvers ask for them: no context is registered itself.
    public static IHostBuilder CreateHostBuilder(string[] args) =>
        Host.CreateDefaultBuilder(args).ConfigureServices(services =>
        {
            services.AddHostedService<Started>();
            services.AddPooledDbContextFactory<NotesContext>(options => options.UseSqlite("Data Source=:memory:"));
            services.AddDbContextFactory<TagsContext>(options => options.UseSqlite("Data Source=:memory:"));
        });
}
