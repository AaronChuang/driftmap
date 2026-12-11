using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.Operations;

namespace Projections.Dotnet;

/// <summary>The raw SQL a project runs: the APIs it hands statements to, the methods that pass them on, and their text.</summary>
internal static partial class CodeModel
{
    private static readonly HashSet<string> EfSql = new(StringComparer.Ordinal)
    {
        "ExecuteSql", "ExecuteSqlAsync", "ExecuteSqlRaw", "ExecuteSqlRawAsync", "ExecuteSqlInterpolated", "ExecuteSqlInterpolatedAsync",
        "FromSql", "FromSqlRaw", "FromSqlInterpolated", "SqlQuery", "SqlQueryRaw",
    };

    /// <summary>Which raw SQL API a call is: EF Core's, Dapper's, or none.</summary>
    private static string? SqlApi(IMethodSymbol method)
    {
        var declared = method.ReducedFrom ?? method;
        if (EfSql.Contains(declared.Name) && declared.ContainingNamespace?.ToDisplayString().StartsWith("Microsoft.EntityFrameworkCore", StringComparison.Ordinal) == true) return "ef";
        if (declared.ContainingType?.ToDisplayString() == "Dapper.SqlMapper") return "dapper";
        return null;
    }

    private readonly record struct Sink(string Api, IOperation? Argument, IMethodSymbol? Via);

    /// <summary>The SQL an operation hands to a raw SQL API: an EF Core or Dapper call, a command's constructor or its CommandText.</summary>
    private static Sink? SqlSink(IOperation operation) => operation switch
    {
        IInvocationOperation invocation when SqlApi(invocation.TargetMethod) is { } api => new(api, invocation.Arguments.FirstOrDefault(SqlArgument)?.Value, null),
        IObjectCreationOperation { Constructor: { } constructor } creation when IsCommand(constructor.ContainingType) =>
            new("command", creation.Arguments.FirstOrDefault(SqlArgument)?.Value, null),
        ISimpleAssignmentOperation { Target: IPropertyReferenceOperation { Property: { Name: "CommandText" } text } } assignment when IsCommand(text.ContainingType) =>
            new("command", assignment.Value, null),
        _ => null,
    };

    private static IMethodSymbol Key(IMethodSymbol method) => (method.ReducedFrom ?? method).OriginalDefinition;

    /// <summary>A method and the interface members it implements.</summary>
    private static IEnumerable<IMethodSymbol> Counterparts(IMethodSymbol method)
    {
        yield return method;
        foreach (var face in method.ContainingType.AllInterfaces)
            foreach (var member in face.GetMembers().OfType<IMethodSymbol>())
                if (SymbolEqualityComparer.Default.Equals(method.ContainingType.FindImplementationForInterfaceMember(member), method))
                    yield return member.OriginalDefinition;
    }

    /// <summary>
    /// Methods that pass one of their parameters on as SQL, directly or through another such method, by the parameter's
    /// ordinal; an interface member counts when the method implementing it does.
    /// </summary>
    private static Dictionary<IMethodSymbol, (string Api, int Ordinal)> SqlRelays(
        List<IMethodSymbol> methods, Func<IMethodSymbol, IEnumerable<IOperation>> operations)
    {
        var relays = new Dictionary<IMethodSymbol, (string Api, int Ordinal)>(SymbolEqualityComparer.Default);
        var bodies = methods.Select(method => (Method: Key(method), Operations: operations(method).ToList())).ToList();
        for (var grew = true; grew;)
        {
            grew = false;
            foreach (var (method, body) in bodies)
            {
                if (relays.ContainsKey(method)) continue;
                foreach (var operation in body)
                {
                    if ((SqlSink(operation) ?? Relayed(relays, operation)) is not { Argument: { } argument } sink) continue;
                    if (Unwrap(argument) is not IParameterReferenceOperation { Parameter: var parameter }
                        || !SymbolEqualityComparer.Default.Equals(parameter.ContainingSymbol.OriginalDefinition, method)) continue;
                    foreach (var each in Counterparts(method)) relays.TryAdd(each, (sink.Api, parameter.Ordinal));
                    grew = true;
                    break;
                }
            }
        }
        return relays;
    }

    /// <summary>The SQL a call hands to a relay: the argument at the relay's SQL parameter.</summary>
    private static Sink? Relayed(Dictionary<IMethodSymbol, (string Api, int Ordinal)> relays, IOperation operation)
    {
        if (operation is not IInvocationOperation invocation || !relays.TryGetValue(Key(invocation.TargetMethod), out var relay)) return null;
        var argument = invocation.Arguments.FirstOrDefault(argument => argument.Parameter?.Ordinal == relay.Ordinal);
        return new(relay.Api, argument?.Value, Key(invocation.TargetMethod));
    }

    private static bool SqlArgument(IArgumentOperation argument) =>
        argument.Parameter?.Type is { SpecialType: SpecialType.System_String } or { Name: "FormattableString" };

    /// <summary>An ADO.NET command type: a DbCommand or an IDbCommand.</summary>
    private static bool IsCommand(ITypeSymbol? type)
    {
        for (var each = type; each is not null; each = each.BaseType)
            if (each.ToDisplayString() == "System.Data.Common.DbCommand") return true;
        return type?.AllInterfaces.Any(face => face.ToDisplayString() == "System.Data.IDbCommand") == true;
    }

    /// <summary>
    /// Text known at compile time: a constant, or an interpolated or concatenated string whose other parts show as
    /// `{expression}`; a local is followed to the value <paramref name="local"/> gives for it.
    /// </summary>
    private static string? SqlText(IOperation? operation, Func<ILocalSymbol, IOperation?>? local = null) => operation is null ? null : Unwrap(operation) switch
    {
        { ConstantValue: { HasValue: true, Value: string text } } => text,
        IInterpolatedStringOperation interpolated => string.Concat(interpolated.Parts.Select(part => part switch
        {
            IInterpolatedStringTextOperation { Text.ConstantValue: { HasValue: true, Value: string text } } => text,
            IInterpolationOperation hole => "{" + hole.Expression.Syntax + "}",
            _ => "{…}",
        })),
        IBinaryOperation { OperatorKind: BinaryOperatorKind.Add } sum =>
            (SqlText(sum.LeftOperand, local) ?? "{" + sum.LeftOperand.Syntax + "}") + (SqlText(sum.RightOperand, local) ?? "{" + sum.RightOperand.Syntax + "}"),
        ILocalReferenceOperation reference when local?.Invoke(reference.Local) is { } value => SqlText(value, local),
        IObjectCreationOperation { Constructor: { } constructor } creation
            when constructor.ContainingType.ToDisplayString() == "System.Uri" && creation.Arguments.Length > 0 =>
            string.Concat(creation.Arguments.Where(argument => argument.Parameter?.Type.SpecialType == SpecialType.System_String
                    || argument.Parameter?.Type.ToDisplayString() == "System.Uri")
                .Select(argument => SqlText(argument.Value, local) ?? "{" + argument.Value.Syntax + "}")),
        _ => null,
    };

    /// <summary>
    /// The texts known at compile time that code sets each property or field to: by assigning it (an object initializer
    /// too) or by passing it to the positional parameter of a record's constructor, which becomes the property of that name.
    /// </summary>
    private static Dictionary<ISymbol, List<string>> AssignedTexts(IEnumerable<IOperation> operations)
    {
        var texts = new Dictionary<ISymbol, List<string>>(SymbolEqualityComparer.Default);
        void Add(ISymbol member, IOperation value)
        {
            if (SqlText(value) is not { } text) return;
            if (!texts.TryGetValue(member.OriginalDefinition, out var list)) texts[member.OriginalDefinition] = list = [];
            if (!list.Contains(text)) list.Add(text);
        }
        foreach (var operation in operations)
        {
            switch (operation)
            {
                case ISimpleAssignmentOperation { Target: IMemberReferenceOperation { Member: IPropertySymbol or IFieldSymbol } target } assignment:
                    Add(target.Member, assignment.Value);
                    break;
                case IObjectCreationOperation { Constructor: { ContainingType.IsRecord: true } constructor } creation:
                    foreach (var argument in creation.Arguments)
                        if (argument.Parameter is { } parameter
                            && constructor.ContainingType.GetMembers(parameter.Name).OfType<IPropertySymbol>().FirstOrDefault() is { } property)
                            Add(property, argument.Value);
                    break;
            }
        }
        return texts;
    }

    private static readonly Regex TableName = new(
        @"\b(?:FROM|JOIN|INTO|UPDATE|MERGE(?:\s+INTO)?|DELETE\s+FROM)\s+((?:\[[^\]]+\]|[\w""]+)(?:\.(?:\[[^\]]+\]|[\w""]+))*)",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    /// <summary>The tables a statement names after FROM, JOIN, INTO, UPDATE or MERGE, inferred from its text.</summary>
    private static string[] Tables(string text) =>
        TableName.Matches(text).Select(match => match.Groups[1].Value.Replace("[", "").Replace("]", "").Replace("\"", ""))
            .Where(name => !name.StartsWith('@') && !name.StartsWith('{'))
            .Distinct(StringComparer.OrdinalIgnoreCase).Order(StringComparer.Ordinal).ToArray();

    private static string Summary(string text)
    {
        var line = Regex.Replace(text, @"\s+", " ").Trim();
        return line.Length <= 60 ? line : line[..57] + "...";
    }
}
