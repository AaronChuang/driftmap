// Stand-ins for ASP.NET Core's controller types, so the fixture needs no web framework reference: the code model
// recognizes them by namespace and name.
namespace Microsoft.AspNetCore.Mvc
{
    public abstract class ControllerBase { }

    [AttributeUsage(AttributeTargets.Class | AttributeTargets.Method, AllowMultiple = true)]
    public sealed class RouteAttribute(string template) : Attribute
    {
        public string Template { get; } = template;
    }

    [AttributeUsage(AttributeTargets.Method)]
    public sealed class HttpGetAttribute(string? template = null) : Attribute
    {
        public string? Template { get; } = template;
    }

    [AttributeUsage(AttributeTargets.Method)]
    public sealed class HttpPostAttribute(string? template = null) : Attribute
    {
        public string? Template { get; } = template;
    }

    [AttributeUsage(AttributeTargets.Method)]
    public sealed class NonActionAttribute : Attribute { }

    [AttributeUsage(AttributeTargets.Class)]
    public sealed class ApiControllerAttribute : Attribute { }
}

namespace Fixture.Web
{
    using Microsoft.AspNetCore.Mvc;

    public static class Routes
    {
        public const string Prefix = "plugin";
    }

    [ApiController]
    [Route(Routes.Prefix + "/[controller]")]
    public sealed class AuthController : ControllerBase
    {
        [HttpPost("sso")]
        public string Sso() => "ok";

        [HttpGet("{id:int}")]
        public string Get(int id) => id.ToString(System.Globalization.CultureInfo.InvariantCulture);

        [HttpGet("/health")]
        public string Health() => "ok";

        [NonAction]
        public string Helper() => "helper";
    }

    public sealed class HomeController : ControllerBase
    {
        public Task<string> IndexAsync() => Task.FromResult("home");
    }
}
