using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Projections.Dotnet;

internal static partial class CodeModel
{
    /// <summary>
    /// The ways through a method's body: one, and one more for each branch, loop, `case` (not `default`), caught
    /// exception, conditional expression, `&amp;&amp;`, `||` and `??` (cyclomatic complexity). A local function is
    /// counted with the method; a type declared inside it is not. Null for a member without a body.
    /// </summary>
    private static int? Branches(ISymbol member)
    {
        if (member is not IMethodSymbol) return null;
        var bodies = member.DeclaringSyntaxReferences
            .Select(reference => reference.GetSyntax())
            .Select(node => node switch
            {
                BaseMethodDeclarationSyntax method => (SyntaxNode?)method.Body ?? method.ExpressionBody,
                AccessorDeclarationSyntax accessor => (SyntaxNode?)accessor.Body ?? accessor.ExpressionBody,
                _ => null,
            })
            .OfType<SyntaxNode>()
            .ToList();
        if (bodies.Count == 0) return null;
        return 1 + bodies.Sum(body => body
            .DescendantNodes(node => node is not BaseTypeDeclarationSyntax)
            .Count(Decides));
    }

    private static bool Decides(SyntaxNode node) => node switch
    {
        // A switch expression's `_` arm is its default.
        SwitchExpressionArmSyntax arm => arm.Pattern is not DiscardPatternSyntax,
        _ => Decision(node.Kind()),
    };

    private static bool Decision(SyntaxKind kind) => kind switch
    {
        SyntaxKind.IfStatement or SyntaxKind.ConditionalExpression or SyntaxKind.ForStatement
            or SyntaxKind.ForEachStatement or SyntaxKind.ForEachVariableStatement or SyntaxKind.WhileStatement
            or SyntaxKind.DoStatement or SyntaxKind.CatchClause or SyntaxKind.CaseSwitchLabel
            or SyntaxKind.CasePatternSwitchLabel
            or SyntaxKind.LogicalAndExpression or SyntaxKind.LogicalOrExpression or SyntaxKind.CoalesceExpression => true,
        _ => false,
    };
}
