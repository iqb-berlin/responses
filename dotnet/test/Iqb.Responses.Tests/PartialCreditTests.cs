using System.Text.Json;
using Xunit;

namespace Iqb.Responses.Tests;

public sealed class PartialCreditTests
{
    private static VariableCodingData Coding(string method, List<string>? processing = null) => new()
    {
        Id = "derived", SourceType = method, DeriveSources = ["a", "b"],
        SourceParameters = new VariableSourceParameters
        {
            Processing = processing ?? ["TAKE_DISPLAYED_AS_ZERO_IF_PARTIAL", "TAKE_EMPTY_AS_ZERO_IF_PARTIAL"]
        }
    };

    [Theory]
    [InlineData("SUM_SCORE")]
    [InlineData("SUM_CODE")]
    [InlineData("CONCAT_CODE")]
    public void Replacements_are_local_and_require_a_coded_answer(string method)
    {
        var completed = new Response { Id = "a", Status = ResponseStatus.CodingComplete, Value = 1d, Code = 2d, Score = 3d };
        var displayed = new Response { Id = "b", Status = ResponseStatus.Displayed, Value = false };
        var before = JsonSerializer.Serialize(new[] { completed, displayed }, IqbJson.Options);
        var result = CodingSchemeFactory.DeriveValue([], Coding(method), [completed, displayed]);
        Assert.Equal(ResponseStatus.ValueChanged, result.Status);
        Assert.Equal(method == "CONCAT_CODE" ? (object)"2_x" : method == "SUM_CODE" ? 2d : 3d, result.Value);
        Assert.Equal(before, JsonSerializer.Serialize(new[] { completed, displayed }, IqbJson.Options));

        Assert.Equal(ResponseStatus.Invalid,
            CodingSchemeFactory.DeriveValue([], Coding(method, []), [completed, displayed]).Status);
        completed.Status = ResponseStatus.Displayed;
        Assert.Equal(ResponseStatus.Displayed,
            CodingSchemeFactory.DeriveValue([], Coding(method), [completed, displayed]).Status);
        displayed.Status = ResponseStatus.Invalid;
        displayed.Value = string.Empty;
        Assert.Equal(ResponseStatus.Invalid,
            CodingSchemeFactory.DeriveValue([], Coding(method), [completed, displayed]).Status);
    }

    [Theory]
    [InlineData("SUM_SCORE")]
    [InlineData("SUM_CODE")]
    [InlineData("CONCAT_CODE")]
    public void Empty_invalid_sources_are_distinct_from_nonempty_invalid_and_pending(string method)
    {
        var completed = new Response { Id = "a", Status = ResponseStatus.CodingComplete, Value = 1d, Code = 0d, Score = 0d };
        var partial = new Response { Id = "b", Status = ResponseStatus.Invalid };
        foreach (var value in new object?[] { null, string.Empty, new List<object?>() })
        {
            partial.Value = value;
            Assert.Equal(ResponseStatus.ValueChanged,
                CodingSchemeFactory.DeriveValue([], Coding(method), [completed, partial]).Status);
        }
        foreach (var value in new object[] { false, 0d, "wrong", " " })
        {
            partial.Value = value;
            Assert.Equal(ResponseStatus.Invalid,
                CodingSchemeFactory.DeriveValue([], Coding(method), [completed, partial]).Status);
        }
        partial.Value = string.Empty;
        completed.Status = ResponseStatus.CodingIncomplete;
        Assert.Equal(ResponseStatus.DerivePending,
            CodingSchemeFactory.DeriveValue([], Coding(method), [completed, partial]).Status);
    }

    [Theory]
    [InlineData("SUM_SCORE")]
    [InlineData("SUM_CODE")]
    [InlineData("CONCAT_CODE")]
    public void Unreached_sources_have_an_independent_local_replacement(string method)
    {
        var coding = Coding(method, ["TAKE_NOT_REACHED_AS_ZERO_IF_PARTIAL"]);
        var first = new Response { Id = "a", Status = ResponseStatus.CodingComplete, Code = 0d, Score = 0d };
        var unreached = new Response { Id = "b", Status = ResponseStatus.NotReached };
        var result = CodingSchemeFactory.DeriveValue([], coding, [first, unreached]);
        Assert.Equal(ResponseStatus.ValueChanged, result.Status);
        Assert.Equal(method == "CONCAT_CODE" ? (object)"0_x" : 0d, result.Value);
        Assert.Equal(ResponseStatus.NotReached, unreached.Status);
        Assert.Equal(ResponseStatus.Invalid, CodingSchemeFactory.DeriveValue([], Coding(method), [first, unreached]).Status);
        Assert.Contains("nicht erreichte Quellantworten als " + (method == "CONCAT_CODE" ? "x" : "0"),
            ToTextFactory.SourceAsText("derived", method, ["a", "b"], coding.SourceParameters));

        foreach (var (sourceStatus, expectedStatus) in new[]
        {
            (ResponseStatus.NotReached, ResponseStatus.NotReached),
            (ResponseStatus.Displayed, ResponseStatus.PartlyDisplayed),
            (ResponseStatus.CodingIncomplete, ResponseStatus.DerivePending),
            (ResponseStatus.Invalid, ResponseStatus.Invalid),
            (ResponseStatus.IntendedIncomplete, ResponseStatus.Invalid)
        })
        {
            first.Status = sourceStatus;
            Assert.Equal(expectedStatus, CodingSchemeFactory.DeriveValue([], coding, [first, unreached]).Status);
        }
    }

    [Theory]
    [InlineData(ResponseStatus.Invalid, null, ResponseStatus.Invalid)]
    [InlineData(ResponseStatus.IntendedIncomplete, "INTENDED_INCOMPLETE_x", ResponseStatus.ValueChanged)]
    public void Concat_handles_legacy_text_codes_on_pre_coded_sources(string code, string? value, string status)
    {
        var first = new Response { Id = "a", Status = ResponseStatus.IntendedIncomplete, Value = "CC", Code = code };
        var second = new Response { Id = "b", Status = ResponseStatus.Displayed };
        var result = CodingSchemeFactory.DeriveValue([], Coding("CONCAT_CODE"), [first, second]);
        Assert.Equal(status, result.Status);
        Assert.Equal(value, result.Value);
        Assert.Null(result.Score);
    }

    [Theory]
    [InlineData(ResponseStatus.Displayed, null, "TAKE_DISPLAYED_AS_ZERO_IF_PARTIAL")]
    [InlineData(ResponseStatus.ValueChanged, "", "TAKE_EMPTY_AS_ZERO_IF_PARTIAL")]
    public void Concat_keeps_intended_codes_and_applies_the_combined_rules(string status, string? value, string option)
    {
        var first = CodingFactory.CreateCodingVariable("a");
        first.Codes = [new CodeData { Id = 0d, Type = "INTENDED_INCOMPLETE" }];
        var second = CodingFactory.CreateCodingVariable("b");
        var derived = Coding("CONCAT_CODE", [option]);
        Assert.Contains("absichtlich unvollständig",
            ToTextFactory.SourceAsText("derived", "CONCAT_CODE", ["a", "b"], derived.SourceParameters));
        derived.Codes = [new CodeData { Type = "RESIDUAL", ManualInstruction = "Check both answers together" }];
        var input = new Response { Id = "a", Status = ResponseStatus.ValueChanged, Value = "CC" };
        var other = new Response { Id = "b", Status = status, Value = value };
        List<Response> Evaluate() => CodingSchemeFactory.Code([input, other], [first, second, derived]);

        var results = Evaluate();
        var source = results.Single(r => r.Id == "a");
        Assert.Equal(ResponseStatus.IntendedIncomplete, source.Status);
        Assert.Equal(0d, source.Code);
        Assert.Equal("CC", source.Value);
        Assert.Equal(value is null ? ResponseStatus.Displayed : ResponseStatus.Invalid, results.Single(r => r.Id == "b").Status);
        var combined = results.Single(r => r.Id == "derived");
        Assert.Equal("0_x", combined.Value);
        Assert.Equal(ResponseStatus.CodingIncomplete, combined.Status);

        derived.Codes = [new CodeData { Id = 0d, Type = "INTENDED_INCOMPLETE" }];
        Assert.Equal(ResponseStatus.IntendedIncomplete, Evaluate().Single(r => r.Id == "derived").Status);
        first.Codes[0].Id = 11d;
        derived.Codes = [new CodeData
        {
            Id = 1d, Type = "PARTIAL_CREDIT", Score = 1d,
            RuleSets = [new RuleSet { Rules = [new CodingRule { Method = "MATCH", Parameters = ["11_x"] }] }]
        }];
        var automatic = Evaluate().Single(r => r.Id == "derived");
        Assert.Equal("11_x", automatic.Value);
        Assert.Equal(ResponseStatus.CodingComplete, automatic.Status);
        Assert.Equal(1d, automatic.Score);
    }

    [Fact]
    public void Intended_incomplete_requires_a_code_and_does_not_enable_sums()
    {
        var intended = new Response { Id = "a", Status = ResponseStatus.IntendedIncomplete, Value = "CC" };
        var other = new Response { Id = "b", Status = ResponseStatus.Displayed };
        string Status(VariableCodingData coding) => CodingSchemeFactory.DeriveValue([], coding, [intended, other]).Status;
        Assert.Equal(ResponseStatus.Invalid, Status(Coding("CONCAT_CODE")));
        intended.Code = 0d;
        Assert.Equal(ResponseStatus.Invalid, Status(Coding("CONCAT_CODE", [])));
        Assert.Equal(ResponseStatus.Invalid, Status(Coding("SUM_SCORE")));
        Assert.Equal(ResponseStatus.Invalid, Status(Coding("SUM_CODE")));
        other.Status = ResponseStatus.Invalid;
        other.Value = "wrong";
        Assert.Equal(ResponseStatus.Invalid, Status(Coding("CONCAT_CODE")));
    }

    [Fact]
    public void Concat_placeholder_is_distinct_from_zero_and_participates_in_sorting()
    {
        var coding = Coding("CONCAT_CODE", ["TAKE_DISPLAYED_AS_ZERO_IF_PARTIAL", "SORT"]);
        var completed = new Response { Id = "b", Status = ResponseStatus.CodingComplete, Value = false, Code = 0d, Score = 0d };
        var partial = new Response { Id = "a", Status = ResponseStatus.Displayed };
        Assert.Equal("0_x", CodingSchemeFactory.DeriveValue([], coding, [completed, partial]).Value);
        partial.Status = ResponseStatus.CodingComplete;
        partial.Code = 0d;
        Assert.Equal("0_0", CodingSchemeFactory.DeriveValue([], coding, [completed, partial]).Value);
        Assert.Contains("angezeigte Quellantworten als x",
            ToTextFactory.SourceAsText("derived", "CONCAT_CODE", ["a", "b"], coding.SourceParameters));
    }
}
