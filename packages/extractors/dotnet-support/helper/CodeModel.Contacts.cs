using System.Collections.Immutable;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Operations;

namespace Projections.Dotnet;

/// <summary>Calls that leave the process: HTTP requests, sent mail, and the framework assemblies that aren't a package's.</summary>
internal static partial class CodeModel
{
    private readonly record struct Outside(string Category, string Label, string? Method, string? Target, string? Assembly);

    private static readonly Dictionary<string, string> HttpVerbs = new(StringComparer.Ordinal)
    {
        ["GetAsync"] = "GET", ["GetStringAsync"] = "GET", ["GetByteArrayAsync"] = "GET", ["GetStreamAsync"] = "GET", ["GetFromJsonAsync"] = "GET",
        ["PostAsync"] = "POST", ["PostAsJsonAsync"] = "POST", ["PutAsync"] = "PUT", ["PutAsJsonAsync"] = "PUT",
        ["PatchAsync"] = "PATCH", ["PatchAsJsonAsync"] = "PATCH", ["DeleteAsync"] = "DELETE", ["DeleteFromJsonAsync"] = "DELETE",
    };

    /// <summary>
    /// An HTTP request: a new <c>HttpRequestMessage</c> (what <c>SendAsync</c> sends) or an <c>HttpClient</c> shortcut
    /// such as <c>GetAsync</c>, with its method and the address when <paramref name="text"/> knows it.
    /// </summary>
    private static Outside? Http(IOperation operation, Func<IOperation?, string?> text)
    {
        IOperation? Argument(ImmutableArray<IArgumentOperation> arguments, string name) =>
            arguments.FirstOrDefault(argument => argument.Parameter?.Name == name)?.Value;
        Outside Request(string verb, IOperation? address)
        {
            // An address not known here still shows the expression it comes from, such as a setting.
            var target = text(address) ?? (address is null ? null : "{" + address.Syntax + "}");
            return new("http", $"{verb} {target ?? "（網址未知）"}", verb, target, null);
        }
        switch (operation)
        {
            case IObjectCreationOperation { Constructor: { } constructor } creation
                when constructor.ContainingType.ToDisplayString() == "System.Net.Http.HttpRequestMessage" && creation.Arguments.Length > 0:
                var verbArgument = Argument(creation.Arguments, "method") ?? creation.Arguments[0].Value;
                var method = Unwrap(verbArgument) switch
                {
                    IPropertyReferenceOperation { Property: var property } when property.ContainingType.ToDisplayString() == "System.Net.Http.HttpMethod" =>
                        property.Name.ToUpperInvariant(),
                    IObjectCreationOperation { Arguments: [var verb] } => text(verb.Value)?.ToUpperInvariant(),
                    _ => null,
                };
                // A method not known here (a copied request's) shows the expression it comes from.
                return Request(method ?? "{" + verbArgument.Syntax + "}", Argument(creation.Arguments, "requestUri"));
            case IInvocationOperation invocation:
                var target = invocation.TargetMethod.ReducedFrom ?? invocation.TargetMethod;
                if (target.ContainingType.ToDisplayString() is not ("System.Net.Http.HttpClient" or "System.Net.Http.Json.HttpClientJsonExtensions")
                    || !HttpVerbs.TryGetValue(target.Name, out var shortcut)) return null;
                return Request(shortcut, Argument(invocation.Arguments, "requestUri"));
            default:
                return null;
        }
    }

    /// <summary>Sending a mail with <c>System.Net.Mail</c> or MailKit.</summary>
    private static Outside? Mail(IOperation operation)
    {
        if (operation is not IInvocationOperation { TargetMethod: var method }) return null;
        var type = method.ContainingType.ToDisplayString();
        var sends = method.Name is "Send" or "SendAsync" or "SendMailAsync";
        return sends && type is "System.Net.Mail.SmtpClient" or "MailKit.Net.Smtp.SmtpClient" or "MailKit.MailTransport"
            ? new("mail", $"寄信（{method.ContainingType.Name}.{method.Name}）", null, null, method.ContainingAssembly.Name)
            : null;
    }

    /// <summary>Assemblies of the runtime, ASP.NET Core and the libraries other models already cover (EF Core, SQL).</summary>
    private static bool Framework(string assembly) =>
        assembly is "mscorlib" or "netstandard" or "Dapper"
        || new[] { "System", "Microsoft.AspNetCore", "Microsoft.Extensions", "Microsoft.EntityFrameworkCore", "Microsoft.Data", "Microsoft.IdentityModel",
            "Microsoft.CSharp", "Microsoft.Win32", "Microsoft.VisualBasic", "Microsoft.JSInterop", "Swashbuckle", "Newtonsoft", "MailKit", "MimeKit" }
            .Any(prefix => assembly == prefix || assembly.StartsWith(prefix + ".", StringComparison.Ordinal));
}
