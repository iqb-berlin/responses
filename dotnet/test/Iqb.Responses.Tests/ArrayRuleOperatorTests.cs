using Xunit;

namespace Iqb.Responses.Tests;

public sealed class ArrayRuleOperatorTests
{
    [Theory]
    [InlineData("ABC-123", null, 0d)]
    [InlineData("ABC-123", "bad", null)]
    [InlineData("bad", "ABC-123", 1d)]
    [InlineData("ABC-123", "ABC-999", 0d)]
    [InlineData("ABC-999", "ABC-123", 1d)]
    public void Fragment_rule_requires_the_selected_position(string first, string? second, double? expected)
    {
        var coding = CodingFactory.CreateCodingVariable("v");
        coding.Fragmenting = @"([A-Za-z]+)-(\d+)";
        coding.Codes = [new CodeData
        {
            Id = 1d, Score = 1, RuleSets = [new RuleSet
            {
                ValueArrayPos = 1,
                Rules = [new CodingRule { Method = "NUMERIC_MATCH", Parameters = ["123"], Fragment = 1 }]
            }]
        }, new CodeData { Id = 0d, Score = 0, Type = "RESIDUAL_AUTO" }];
        var values = new List<object?> { first };
        if (second is not null) values.Add(second);
        var result = CodingFactory.Code(new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = values }, coding);
        Assert.Equal(expected is null ? ResponseStatus.CodingError : ResponseStatus.CodingComplete, result.Status);
        Assert.Equal(expected, result.Code);
        Assert.Equal(expected, result.Score);
    }

    [Theory]
    [InlineData("LENGTH", "2")]
    [InlineData("SUM", "0")]
    public void Aggregates_work_even_when_no_member_matches_the_pattern(string position, string expected)
    {
        var coding = CodingFactory.CreateCodingVariable("v");
        coding.Fragmenting = @"^(\d+) cm$";
        var rule = new CodingRule { Method = "NUMERIC_MATCH", Parameters = [expected], Fragment = 0 };
        coding.Codes = [
            new CodeData { Id = 1d, Score = 1, RuleSets = [new RuleSet { ValueArrayPos = position, Rules = [rule] }] },
            new CodeData { Id = 0d, Score = 0, Type = "RESIDUAL_AUTO" }
        ];
        var response = new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = new[] { "x", "y" } };
        var match = CodingFactory.Code(response, coding);
        Assert.Equal(ResponseStatus.CodingComplete, match.Status);
        Assert.Equal(1d, match.Code);
        Assert.Equal(1d, match.Score);
        rule.Parameters = ["99"];
        var fallback = CodingFactory.Code(response, coding);
        Assert.Equal(ResponseStatus.CodingComplete, fallback.Status);
        Assert.Equal(0d, fallback.Code);
        Assert.Equal(0d, fallback.Score);
    }

    private static VariableCodingData SumCoding(string threshold, int fragment = 0)
    {
        var coding = CodingFactory.CreateCodingVariable("v");
        coding.Fragmenting = @"^(\d+)?x$";
        var rule = new CodingRule { Method = "NUMERIC_MATCH", Parameters = [threshold], Fragment = fragment };
        coding.Codes = [
            new CodeData { Id = 1, Score = 1, RuleSets = [new RuleSet { ValueArrayPos = "SUM", Rules = [rule] }] },
            new CodeData { Id = 0, Score = 0, Type = "RESIDUAL_AUTO" }
        ];
        return coding;
    }

    [Theory]
    [InlineData("5x", "x", "5", 1d)]
    [InlineData("x", "5x", "5", 1d)]
    [InlineData("2x", "3x", "5", 1d)]
    [InlineData("x", "x", "5", 0d)]
    [InlineData("x", "x", "0", 1d)]
    public void Sum_skips_unmatched_optional_captures(string first, string second, string threshold, double expected)
    {
        var response = new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = new[] { first, second } };
        var result = CodingFactory.Code(response, SumCoding(threshold));
        Assert.Equal(ResponseStatus.CodingComplete, result.Status);
        Assert.Equal(expected, result.Code);
        Assert.Equal(expected, result.Score);
    }

    [Fact]
    public void Sum_still_rejects_a_fragment_index_outside_the_pattern()
    {
        var response = new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = new[] { "5x", "x" } };
        var result = CodingFactory.Code(response, SumCoding("5", fragment: 1));
        Assert.Equal(ResponseStatus.CodingError, result.Status);
        Assert.Null(result.Code);
        Assert.Null(result.Score);
    }

    [Fact]
    public void Only_position_zero_can_address_a_scalar_even_after_fragmentation()
    {
        var set = new RuleSet { ValueArrayPos = 1, Rules = [new CodingRule { Method = "IS_NULL" }] };
        Assert.False(RuleEngine.IsMatchRuleSet(null, set, false, []));
        Assert.True(RuleEngine.IsMatchRuleSet(new object?[] { 0, null }, set, true, []));
        set.ValueArrayPos = 0;
        Assert.True(RuleEngine.IsMatchRuleSet(null, set, false, []));
        var coding = CodingFactory.CreateCodingVariable("v");
        coding.Fragmenting = @"([A-Za-z]+)-(\d+)";
        set.Rules = [new CodingRule { Method = "NUMERIC_MATCH", Parameters = ["123"], Fragment = 1 }];
        coding.Codes = [new CodeData { Id = 1, Score = 1, RuleSets = [set] }];
        var response = new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = "ABC-123", Code = 9d, Score = 3d };
        Assert.Equal(1d, CodingFactory.Code(response, coding).Score);
        set.ValueArrayPos = 1;
        var result = CodingFactory.Code(response, coding);
        Assert.Equal(ResponseStatus.CodingIncomplete, result.Status);
        Assert.Null(result.Code);
        Assert.Null(result.Score);
        var incomplete = Assert.Single(CodingSchemeFactory.Code([response], [coding]));
        Assert.Equal(ResponseStatus.CodingIncomplete, incomplete.Status);
        Assert.Null(incomplete.Code);
        Assert.Null(incomplete.Score);
        coding.Codes.Add(new CodeData { Id = 7, Type = "RESIDUAL_AUTO", Score = 0 });
        Assert.Equal(7d, CodingFactory.Code(response, coding).Code);
        coding.Fragmenting = "(";
        result = CodingFactory.Code(response, coding);
        Assert.Equal(ResponseStatus.CodingError, result.Status);
        Assert.Null(result.Code);
        Assert.Null(result.Score);
        Assert.Equal(9d, response.Code);
        Assert.Equal(3d, response.Score);
    }

    [Fact]
    public void Unparseable_scalar_point_cannot_silently_receive_a_residual_score()
    {
        var coding = CodingFactory.CreateCodingVariable("v");
        coding.Fragmenting = @"^A = \((\d+), (\d+)\)$";
        coding.Codes = [new CodeData { Id = 1, RuleSets = [new RuleSet
        {
            Rules = [new CodingRule { Method = "NUMERIC_MATCH", Parameters = ["1"], Fragment = 0 }]
        }] }, new CodeData { Id = 0, Type = "RESIDUAL_AUTO", Score = 0 }];
        var response = new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = "A = {}" };
        var malformed = CodingFactory.Code(response, coding);
        Assert.Equal(ResponseStatus.CodingError, malformed.Status);
        Assert.Null(malformed.Code);
        Assert.Null(malformed.Score);
        response.Value = "A = (9, 2)";
        Assert.Equal(0d, CodingFactory.Code(response, coding).Score);
    }

    [Fact]
    public void Only_changed_answers_lose_stale_results_even_when_coding_is_skipped()
    {
        var coding = CodingFactory.CreateCodingVariable("v");
        var response = new Response { Id = "v", Status = ResponseStatus.CodingComplete, Code = 9d, Score = 3, Value = "A" };
        Response Evaluate() => Assert.Single(CodingSchemeFactory.Code([response], [coding]));
        Assert.Equal(3d, Evaluate().Score);
        response.Status = ResponseStatus.ValueChanged;
        var uncoded = Evaluate();
        Assert.Equal(ResponseStatus.NoCoding, uncoded.Status);
        Assert.Null(uncoded.Code);
        Assert.Null(uncoded.Score);
        response.Value = Array.Empty<string>();
        var invalid = Evaluate();
        Assert.Equal(ResponseStatus.Invalid, invalid.Status);
        Assert.Null(invalid.Code);
        Assert.Null(invalid.Score);
        Assert.Equal(3d, response.Score);
    }

    [Theory]
    [InlineData(null, ResponseStatus.CodingComplete)]
    [InlineData("A", ResponseStatus.CodingComplete)]
    [InlineData("B", ResponseStatus.CodingIncomplete)]
    public void Legacy_minus_one_matches_the_loader_on_direct_calls(string? second, string status)
    {
        var set = new RuleSet { ValueArrayPos = -1, Rules = [new CodingRule { Method = "MATCH", Parameters = ["A"] }] };
        var coding = CodingFactory.CreateCodingVariable("v");
        coding.Codes = [new CodeData { Id = 1, RuleSets = [set] }];
        var loaded = new CodingScheme([coding]).VariableCodings[0];
        var values = new List<string> { "A" };
        if (second is not null) values.Add(second);
        var response = new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = values };
        var direct = CodingFactory.Code(response, coding);
        Assert.Equal(status, direct.Status);
        Assert.Equal(CodingFactory.Code(response, loaded).Status, direct.Status);
        Assert.Equal(-1d, set.ValueArrayPos);
    }

    [Fact]
    public void Fractional_positions_are_invalid_even_without_position_labels()
    {
        var coding = CodingFactory.CreateCodingVariable("v");
        coding.Codes = [new CodeData { Id = 1, RuleSets = [new RuleSet
        {
            ValueArrayPos = 0.5d, Rules = [new CodingRule { Method = "IS_EMPTY" }]
        }] }];
        var info = new VariableInfo { Id = "v", Type = "STRING", Multiple = true };
        Assert.Contains(CodingSchemeFactory.Validate([info], [coding]),
            problem => problem.Type == "RULESET_VALUE_ARRAY_POS_INVALID" && problem.Breaking);
    }

    [Theory]
    [InlineData(null)]
    [InlineData(0)]
    public void Missing_capture_is_distinct_from_the_text_undefined(int? position)
    {
        var coding = CodingFactory.CreateCodingVariable("v");
        coding.Fragmenting = "^(A)(?:-(.*))?$";
        coding.Codes = [new CodeData { Id = 1, RuleSets = [new RuleSet
        {
            ValueArrayPos = position,
            Rules = [new CodingRule { Method = "MATCH_REGEX", Fragment = 1, Parameters = ["^undefined$"] }]
        }] }, new CodeData { Id = 0, Type = "RESIDUAL_AUTO" }];
        var response = new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = new[] { "A" } };
        Assert.Equal(0d, CodingFactory.Code(response, coding).Code);
        response.Value = new[] { "A-undefined" };
        Assert.Equal(1d, CodingFactory.Code(response, coding).Code);
    }

    [Fact]
    public void Missing_position_is_distinct_from_an_explicit_null()
    {
        var set = new RuleSet { ValueArrayPos = 0, Rules = [new CodingRule { Method = "IS_NULL" }] };
        var values = new List<object?> { null };
        Assert.True(RuleEngine.IsMatchRuleSet(values, set, true, []));
        set.ValueArrayPos = 1;
        Assert.False(RuleEngine.IsMatchRuleSet(values, set, true, []));
    }

    [Theory]
    [InlineData("ANY", false, true)]
    [InlineData("ANY", true, false)]
    [InlineData("ANY_OPEN", true, true)]
    [InlineData(null, true, true)]
    public void Fragmented_markings_apply_OR_to_each_selected_range(string? position, bool includeTarget, bool matches)
    {
        var coding = CodingFactory.CreateCodingVariable("v");
        coding.Fragmenting = "^(\\d+)-(\\d+)-#";
        coding.Codes = [new CodeData
        {
            Id = 41d,
            RuleSets = [new RuleSet
            {
                ValueArrayPos = position,
                RuleOperatorAnd = false,
                Rules = [
                    new CodingRule { Method = "NUMERIC_MORE_THAN", Parameters = ["74"], Fragment = 0 },
                    new CodingRule { Method = "NUMERIC_LESS_THAN", Parameters = ["74"], Fragment = 1 }
                ]
            }]
        }];
        var values = new List<object?> { "69-70-#f9f871", "78-79-#f9f871" };
        if (includeTarget) values.Add("74-74-#f9f871");
        var result = CodingFactory.Code(new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = values }, coding);
        Assert.Equal(matches ? ResponseStatus.CodingComplete : ResponseStatus.CodingIncomplete, result.Status);
    }

    [Theory]
    [InlineData("ANY", false, true)]
    [InlineData("ANY_OPEN", false, true)]
    [InlineData("ANY", true, false)]
    [InlineData("ANY_OPEN", true, false)]
    [InlineData(null, false, true)]
    [InlineData(null, true, true)]
    public void Array_references_respect_OR_and_AND_without_changing_omitted_references(
        string? position, bool and, bool matches)
    {
        var coding = CodingFactory.CreateCodingVariable("v");
        coding.Codes = [new CodeData
        {
            Id = 41d,
            Type = "NO_CREDIT",
            Score = 0,
            RuleSets = [new RuleSet
            {
                ValueArrayPos = position,
                RuleOperatorAnd = and,
                Rules = [
                    new CodingRule { Method = "MATCH", Parameters = ["A"] },
                    new CodingRule { Method = "MATCH", Parameters = ["B"] }
                ]
            }]
        }];
        var response = new Response
        {
            Id = "v", Status = ResponseStatus.ValueChanged, Value = new List<object?> { "A", "B" }
        };

        var result = CodingFactory.Code(response, coding);
        Assert.Equal(matches ? ResponseStatus.CodingComplete : ResponseStatus.CodingIncomplete, result.Status);
        if (matches) Assert.Equal(41d, result.Code);
        Assert.Equal(position, coding.Codes[0].RuleSets![0].ValueArrayPos);
    }
}
