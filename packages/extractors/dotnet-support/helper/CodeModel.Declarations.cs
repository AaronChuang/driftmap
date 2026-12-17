using Microsoft.CodeAnalysis;

namespace Projections.Dotnet;

/// <summary>A project's own types and members, with their containment, inheritance and the types they hold or use.</summary>
internal static partial class CodeModel
{
    /// <summary>Records an own type: its kind, namespace and signature, and the bases and interfaces outside the repository.</summary>
    private static void DeclareType(Builder builder, INamedTypeSymbol type)
    {
        var typeId = Id(type)!;
        var data = new Dictionary<string, object?>
        {
            ["typeKind"] = type.IsRecord ? (type.IsValueType ? "record struct" : "record class") : type.TypeKind.ToString().ToLowerInvariant(),
            ["namespace"] = type.ContainingNamespace.IsGlobalNamespace ? null : type.ContainingNamespace.ToDisplayString(),
            ["signature"] = type.ToDisplayString(),
        };
        if (type.IsAbstract && type.TypeKind == TypeKind.Class) data["abstract"] = true;
        if (type.IsSealed && type.TypeKind == TypeKind.Class) data["sealed"] = true;
        var external = new List<string>();
        if (type.BaseType is { SpecialType: not (SpecialType.System_Object or SpecialType.System_ValueType or SpecialType.System_Enum) } baseType
            && !builder.Own(baseType.OriginalDefinition) && !builder.Sibling(baseType.OriginalDefinition))
            data["base"] = baseType.ToDisplayString();
        foreach (var face in type.Interfaces.Where(face => !builder.Own(face.OriginalDefinition) && !builder.Sibling(face.OriginalDefinition))) external.Add(face.ToDisplayString());
        if (external.Count > 0) data["interfaces"] = external;
        builder.Entity(type, typeId, "type", data);
    }

    /// <summary>Links an own type to its outer type, base and interfaces, and records its members.</summary>
    private static void DeclareMembers(Builder builder, INamedTypeSymbol type)
    {
        var typeId = Id(type)!;
        if (type.ContainingType is { } outer && builder.Own(outer)) builder.Link("contains", Id(outer)!, typeId, "type");
        if (type.BaseType?.OriginalDefinition is { } baseType && builder.Target(baseType) is { } baseId) builder.Link("inherits", typeId, baseId, "base");
        foreach (var face in type.Interfaces)
            if (builder.Target(face.OriginalDefinition) is { } faceId) builder.Link("implements", typeId, faceId, "interface");
        foreach (var member in type.GetMembers()) DeclareMember(builder, type, typeId, member);
    }

    /// <summary>Records a member the model draws, with the own types it holds or takes as parameters.</summary>
    private static void DeclareMember(Builder builder, INamedTypeSymbol type, string typeId, ISymbol member)
    {
        if (Kind(type, member) is not { } kind || Id(member) is not { } memberId) return;
        var data = new Dictionary<string, object?> { ["memberKind"] = kind, ["signature"] = member.ToDisplayString(MemberFormat) };
        switch (member)
        {
            case IFieldSymbol field: data["type"] = field.Type.ToDisplayString(); break;
            case IPropertySymbol property: data["type"] = property.Type.ToDisplayString(); break;
            case IEventSymbol @event: data["type"] = @event.Type.ToDisplayString(); break;
            case IMethodSymbol method when method.MethodKind != MethodKind.Constructor: data["returns"] = method.ReturnType.ToDisplayString(); break;
        }
        // The declaration's text is read where it is shown; the model keeps a digest of it, so a change to the
        // text is still a change of the member, and where it is.
        if (Source(member) is { } source) data["sourceHash"] = Digest(source);
        if (Branches(member) is { } branches) data["branches"] = branches;
        if (member is IMethodSymbol action && Route(type, action) is { } route)
        {
            data["route"] = route.Template;
            if (route.Method is not null) data["httpMethod"] = route.Method;
        }
        builder.Entity(member, memberId, "member", data, Declaration(builder.Root, member));
        builder.Link("contains", typeId, memberId, "member");
        var held = member switch { IFieldSymbol field => field.Type, IPropertySymbol property => property.Type, _ => null };
        if (held is not null)
            foreach (var target in Named(held))
                if (builder.Target(target) is { } heldId) builder.Link("holds", typeId, heldId, member.Name, new() { ["member"] = memberId });
        if (member is IMethodSymbol { Parameters: var parameters })
            foreach (var target in parameters.SelectMany(parameter => Named(parameter.Type)))
                if (builder.Target(target) is { } usedId) builder.Link("uses", typeId, usedId, "parameter");
    }
}
