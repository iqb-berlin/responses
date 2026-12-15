using Xunit;

namespace Iqb.Responses.Tests;

public sealed class IntendedScoreTests
{
    [Theory]
    [InlineData("ANY", "B")]
    [InlineData("ANY_OPEN", "C")]
    public void Matched_status_identifier_contributes_zero_to_sum(string position, string second)
    {
        var a = CodingFactory.CreateCodingVariable("a");
        a.Codes = [new CodeData
        {
            Id = ResponseStatus.IntendedIncomplete, Score = 1d, Type = "FULL_CREDIT",
            RuleSets = [new RuleSet { ValueArrayPos = position, RuleOperatorAnd = false,
                Rules = [new CodingRule { Method = "MATCH", Parameters = ["A"] },
                         new CodingRule { Method = "MATCH", Parameters = ["B"] }] }]
        }];
        var first = CodingFactory.Code(new Response { Id = "a", Status = ResponseStatus.ValueChanged,
            Value = new List<object?> { "A", second } }, a);
        Assert.Equal(ResponseStatus.IntendedIncomplete, first.Status);
        Assert.Equal(0d, first.Code);
        Assert.Equal(0d, first.Score);
        var other = new Response { Id = "b", Status = ResponseStatus.CodingComplete, Code = 0d, Score = 0d };
        var sum = new VariableCodingData { Id = "sum", SourceType = "SUM_SCORE", DeriveSources = ["a", "b"] };
        Assert.Equal(0d, CodingSchemeFactory.DeriveValue([], sum, [first, other]).Value);
    }

    [Fact]
    public void Intended_residual_keeps_its_configured_code_and_score()
    {
        var coding = CodingFactory.CreateCodingVariable("a");
        coding.Codes = [new CodeData { Id = 11d, Type = ResponseStatus.IntendedIncomplete, Score = 2d }];
        var result = CodingFactory.Code(new Response { Id = "a", Status = ResponseStatus.ValueChanged, Value = "CC" }, coding);
        Assert.Equal(ResponseStatus.IntendedIncomplete, result.Status);
        Assert.Equal(11d, result.Code);
        Assert.Equal(2d, result.Score);
    }
}
