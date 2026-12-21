using Xunit;

namespace Iqb.Responses.Tests;

public sealed class UnicodeMinusTests
{
    private static IReadOnlyList<Response> Evaluate(string value)
    {
        var source = CodingFactory.CreateCodingVariable("v");
        source.Codes = [
            new CodeData { Id = 2, RuleSets = [new RuleSet
            {
                Rules = [new CodingRule { Method = "NUMERIC_MATCH", Parameters = ["-1"] }]
            }] },
            new CodeData { Id = 0, Type = "RESIDUAL_AUTO", Score = 0 }
        ];
        var solver = CodingFactory.CreateCodingVariable("d");
        solver.SourceType = "SOLVER";
        solver.DeriveSources = ["v"];
        solver.SourceParameters = new VariableSourceParameters { SolverExpression = "${v:0:INC} + 1", Processing = [] };
        solver.Codes = [new CodeData { Id = 3, Score = 1, RuleSets = [new RuleSet
        {
            Rules = [new CodingRule { Method = "NUMERIC_MATCH", Parameters = ["0"] }]
        }] }];
        return CodingSchemeFactory.Code([new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = value }], [source, solver]);
    }

    [Theory]
    [InlineData("-")]
    [InlineData("–")]
    [InlineData("−")]
    public void Leading_minus_is_normalized_only_in_numeric_contexts(string sign)
    {
        var value = sign + "1";
        Assert.Equal(-1d, ValueTransforms.GetValueAsNumber(value));
        Assert.Equal(-3.14d, ValueTransforms.GetValueAsNumber(sign + "3,14"));
        var text = CodingFactory.CreateCodingVariable("v");
        text.Codes = [new CodeData { Id = 1, RuleSets = [new RuleSet
        {
            Rules = [new CodingRule { Method = "MATCH", Parameters = ["-1"] }]
        }] }];
        var response = new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = value };
        Assert.Equal(sign == "-" ? 1d : null, CodingFactory.Code(response, text).Code);
        var results = Evaluate(value);
        var source = results.Single(r => r.Id == "v");
        Assert.Equal(value, source.Value);
        Assert.Equal(2d, source.Code);
        var derived = results.Single(r => r.Id == "d");
        Assert.Equal(0d, derived.Value);
        Assert.Equal(3d, derived.Code);
        Assert.Equal(1d, derived.Score);
    }

    [Theory]
    [InlineData("-")]
    [InlineData("–")]
    [InlineData("−")]
    [InlineData("1–2")]
    [InlineData("3−1")]
    [InlineData("−1x")]
    [InlineData("–abc")]
    public void Invalid_number_uses_the_configured_incomplete_policy(string value)
    {
        Assert.Null(ValueTransforms.GetValueAsNumber(value));
        Assert.Equal(ResponseStatus.CodingIncomplete, Evaluate(value).Single(r => r.Id == "d").Status);
    }
}
