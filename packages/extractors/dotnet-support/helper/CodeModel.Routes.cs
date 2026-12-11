using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;

namespace Projections.Dotnet;

/// <summary>The routes ASP.NET Core controller actions answer.</summary>
internal static partial class CodeModel
{
    /// <summary>
    /// The route an ASP.NET Core controller action answers, as its attributes or the conventional
    /// <c>{controller}/{action}</c> route give it: the template, without constraints and with
    /// <c>[controller]</c> and <c>[action]</c> replaced, and the HTTP method when the action names one.
    /// The application's path base is deployment configuration and is not part of it.
    /// </summary>
    private static (string Template, string? Method)? Route(INamedTypeSymbol type, IMethodSymbol action)
    {
        if (action.MethodKind != MethodKind.Ordinary || action.IsStatic || action.DeclaredAccessibility != Accessibility.Public) return null;
        if (!IsController(type) || Attributes(action).Any(attribute => attribute.AttributeClass?.Name == "NonActionAttribute")) return null;
        var controller = Regex.Replace(type.Name, "Controller$", "");
        var name = Regex.Replace(action.Name, "Async$", "");
        var prefixes = Inherited(type)
            .SelectMany(each => Attributes(each))
            .Where(attribute => attribute.AttributeClass?.Name == "RouteAttribute")
            .Select(Template)
            .Take(1)
            .ToList();
        string? method = null;
        string? own = null;
        var routed = prefixes.Count > 0;
        foreach (var attribute in Attributes(action))
        {
            var attributeName = attribute.AttributeClass?.Name ?? "";
            if (attributeName == "RouteAttribute")
            {
                own = Template(attribute);
                routed = true;
            }
            else if (Regex.Match(attributeName, "^Http(Get|Post|Put|Delete|Patch|Head|Options)Attribute$") is { Success: true } verb)
            {
                method = verb.Groups[1].Value.ToUpperInvariant();
                if (Template(attribute) is { Length: > 0 } template) own = template;
                routed = true;
            }
        }
        string combined;
        if (!routed) combined = $"{controller}/{name}";
        else if (own is not null && (own.StartsWith('/') || own.StartsWith("~/"))) combined = own.TrimStart('~');
        else combined = string.Join("/", new[] { prefixes.FirstOrDefault(), own }.Where(part => !string.IsNullOrEmpty(part)));
        combined = combined.Replace("[controller]", controller, StringComparison.OrdinalIgnoreCase)
            .Replace("[action]", name, StringComparison.OrdinalIgnoreCase);
        // `{id:int}`, `{id?}` and `{*rest}` all stand for one parameter.
        combined = Regex.Replace(combined, @"\{\*{0,2}([A-Za-z_][\w]*)[^}]*\}", "{$1}").Trim('/');
        return (combined, method);
    }

    private static bool IsController(INamedTypeSymbol type) =>
        !type.IsAbstract && type.DeclaredAccessibility == Accessibility.Public
        && (Inherited(type).Any(each => each.Name is "ControllerBase" or "Controller" && each.ContainingNamespace?.ToDisplayString() == "Microsoft.AspNetCore.Mvc")
            || Attributes(type).Any(attribute => attribute.AttributeClass?.Name == "ApiControllerAttribute"));

    /// <summary>The type and its base types, nearest first.</summary>
    private static IEnumerable<INamedTypeSymbol> Inherited(INamedTypeSymbol type)
    {
        for (var current = type; current is not null; current = current.BaseType) yield return current;
    }

    private static IEnumerable<AttributeData> Attributes(ISymbol symbol) => symbol.GetAttributes();

    /// <summary>A route attribute's template: its first argument, a constant the compiler has already folded.</summary>
    private static string? Template(AttributeData attribute) =>
        attribute.ConstructorArguments.FirstOrDefault() is { Kind: TypedConstantKind.Primitive, Value: string text } ? text : null;
}
