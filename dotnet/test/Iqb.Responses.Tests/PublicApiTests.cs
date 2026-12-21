using System.Globalization;
using System.Text.Json;
using Xunit;

namespace Iqb.Responses.Tests;

public sealed class PublicApiTests
{
    [Theory]
    [InlineData(0d, "NUMERIC_MATCH")]
    [InlineData(false, "IS_FALSE")]
    [InlineData("", "IS_EMPTY")]
    [InlineData(null, "IS_NULL")]
    public void Copy_preserves_the_original_value_through_coding(object? value, string method)
    {
        var source = Coding("base", "BASE");
        source.SourceParameters = new VariableSourceParameters { Processing = ["TAKE_EMPTY_AS_VALID"] };
        var copy = Coding("copy", "COPY_VALUE", "base");
        var rule = new CodingRule { Method = method, Parameters = method == "NUMERIC_MATCH" ? ["0"] : [] };
        copy.Codes = [new CodeData { Id = 1d, Score = 1, RuleSets = [new RuleSet { Rules = [rule] }] }];
        var response = new Response { Id = "base", Status = ResponseStatus.ValueChanged, Value = value };
        var result = CodingSchemeFactory.Code([response], [source, copy]).Single(r => r.Id == "copy");

        Assert.Equal(value, result.Value);
        Assert.Equal(ResponseStatus.CodingComplete, result.Status);
        Assert.Equal(1d, result.Code);
        Assert.Equal(1d, result.Score);
    }

    [Fact]
    public void Validation_reports_source_and_identity_problems()
    {
        var baseInfo = Info("base", "string");
        var baseCoding = Coding("base", "BASE");
        baseCoding.Codes = null;
        var missingBase = Coding("missing", "BASE");
        var copied = Coding("copy", "COPY_VALUE", "derived", "base");
        var derived = Coding("derived", "SUM_CODE", "base");
        var missingSource = Coding("missing-source", "SUM_CODE", "absent", "base");
        var noValue = Coding("base", "BASE_NO_VALUE");

        var problems = CodingSchemeFactory.Validate(
            [baseInfo, Info("base", "string")],
            [baseCoding, missingBase, copied, derived, missingSource, noValue]);

        Assert.Contains(problems, item => item.Type == "INVALID_SOURCE" && item.Breaking);
        Assert.Contains(problems, item => item.Type == "SOURCE_MISSING" && item.Breaking);
        Assert.Contains(problems, item => item.Type == "MORE_THAN_ONE_SOURCE" && !item.Breaking);
        Assert.Contains(problems, item => item.Type == "VALUE_COPY_NOT_FROM_BASE" && !item.Breaking);
        Assert.Contains(problems, item => item.Type == "ONLY_ONE_SOURCE" && !item.Breaking);
        Assert.Contains(problems, item => item.Type == "VACANT" && !item.Breaking);
    }

    [Theory]
    [InlineData("NUMERIC_LESS_THAN", true, false, false)]
    [InlineData("NUMERIC_MAX", true, true, false)]
    [InlineData("NUMERIC_MORE_THAN", false, false, true)]
    [InlineData("NUMERIC_MIN", false, true, true)]
    public void Comparisons_use_the_full_decimal_threshold(string method, bool below, bool equal, bool above)
    {
        foreach (var threshold in new[] { "4,5", "4.5", " 4.5 ", "+45e-1" })
        {
            var set = new RuleSet { Rules = [new CodingRule { Method = method, Parameters = [threshold] }] };
            Assert.Equal(below, RuleEngine.IsMatchRuleSet("4,2", set, false, []));
            Assert.Equal(equal, RuleEngine.IsMatchRuleSet(4.5d, set, false, []));
            Assert.Equal(above, RuleEngine.IsMatchRuleSet("4.8", set, false, []));
        }
    }

    [Theory]
    [InlineData("-4,5", true)]
    [InlineData(".5", true)]
    [InlineData("0", true)]
    [InlineData("+45e-1", true)]
    [InlineData("4foo", false)]
    [InlineData("4.5,6", false)]
    [InlineData("4\n5", false)]
    [InlineData("", false)]
    [InlineData("1e400", false)]
    public void Comparison_parameters_are_validated_as_evaluated(string threshold, bool valid)
    {
        var set = new RuleSet { Rules = [new CodingRule { Method = "NUMERIC_MAX", Parameters = [threshold] }] };
        var coding = Coding("v", "BASE");
        coding.Codes = [new CodeData { Id = 1d, RuleSets = [set] }];
        var problems = CodingSchemeFactory.Validate([Info("v", "number")], [coding]);
        Assert.Equal(!valid, problems.Any(p => p.Type == "RULE_PARAMETER_INVALID" && p.Breaking));
        Assert.Equal(valid, RuleEngine.IsMatchRuleSet(-5d, set, false, []));
    }

    [Theory]
    [InlineData("4foo", false)]
    [InlineData("4\r\n5foo", false)]
    [InlineData("4\n", false)]
    [InlineData("-4,5\n4.5", true)]
    [InlineData("0", true)]
    public void Numeric_match_validates_every_parameter_and_line(string parameter, bool valid)
    {
        var coding = Coding("v", "BASE");
        var rule = new CodingRule { Method = "NUMERIC_MATCH", Parameters = ["3", parameter] };
        coding.Codes = [new CodeData { Id = 1, RuleSets = [new RuleSet { Rules = [rule] }] }];
        var problems = CodingSchemeFactory.Validate([Info("v", "STRING")], [coding]);
        Assert.Equal(!valid, problems.Any(p => p.Type == "RULE_PARAMETER_INVALID" && p.Breaking));
    }

    [Theory]
    [InlineData("4,8", "4,2", false)]
    [InlineData("4.8", "4.2", false)]
    [InlineData("4foo", "5", false)]
    [InlineData("4,2", "4,8", true)]
    [InlineData("4.2", "4.8", true)]
    [InlineData("4,2", "4.8", true)]
    public void Numeric_ranges_validate_the_same_bounds_they_evaluate(string lower, string upper, bool valid)
    {
        foreach (var method in new[] { "NUMERIC_RANGE", "NUMERIC_FULL_RANGE" })
        {
            var coding = Coding("v", "BASE");
            var set = new RuleSet { Rules = [new CodingRule { Method = method, Parameters = [lower, upper] }] };
            coding.Codes = [new CodeData { Id = 1, RuleSets = [set] }];
            var problems = CodingSchemeFactory.Validate([Info("v", "STRING")], [coding]);
            Assert.Equal(!valid, problems.Any(p => p.Type == "RULE_NUMERIC_RANGE_INVALID" && p.Breaking));
            Assert.Equal(valid, RuleEngine.IsMatchRuleSet("4,5", set, false, []));
        }
    }

    [Fact]
    public void Validation_reports_rule_problems()
    {
        var info = Info("x", "attachment", multiple: false);
        var coding = Coding("x", "BASE");
        coding.Codes =
        [
            new CodeData
            {
                Id = 7d,
                RuleSets =
                [
                    new RuleSet
                    {
                        ValueArrayPos = "WRONG",
                        Rules =
                        [
                            new CodingRule { Method = "NUMERIC_MIN", Parameters = ["not-a-number"], Fragment = 0 },
                            new CodingRule { Method = "NUMERIC_RANGE", Parameters = ["4", "2"] },
                            new CodingRule { Method = "MATCH_REGEX", Parameters = ["["] },
                            new CodingRule { Method = "IS_TRUE", Parameters = ["extra"] }
                        ]
                    },
                    new RuleSet { ValueArrayPos = -1d, Rules = [new CodingRule { Method = "IS_EMPTY" }] }
                ]
            }
        ];

        var problems = CodingSchemeFactory.Validate([info], [coding]);

        Assert.Contains(problems, item => item.Type == "RULESET_VALUE_ARRAY_POS_INVALID");
        Assert.Contains(problems, item => item.Type == "RULE_PARAMETER_COUNT_MISMATCH");
        Assert.Contains(problems, item => item.Type == "RULE_PARAMETER_INVALID");
        Assert.Contains(problems, item => item.Type == "RULE_NUMERIC_RANGE_INVALID");
        Assert.Contains(problems, item => item.Type == "RULE_REGEX_INVALID");
        Assert.All(problems.Where(item => item.Type.StartsWith("RULE", StringComparison.Ordinal)), item => Assert.Equal("7", item.Code));
    }

    [Theory]
    [InlineData("")]
    [InlineData("^Licht$\n")]
    [InlineData("^Licht$\r\n\r\n^Baum$")]
    [InlineData("\n\n")]
    public void Empty_regex_alternatives_warn_once_without_changing_scores(string parameter)
    {
        var coding = Coding("v", "BASE");
        var rule = new CodingRule { Method = "MATCH_REGEX", Parameters = [parameter] };
        coding.Codes = [new CodeData { Id = 1, Score = 1, RuleSets = [new RuleSet { Rules = [rule] }] }];
        var problem = Assert.Single(CodingSchemeFactory.Validate([Info("v", "STRING")], [coding]));
        Assert.Equal("RULE_PARAMETER_INVALID", problem.Type);
        Assert.False(problem.Breaking);
        Assert.Equal("v", problem.VariableId);
        Assert.Equal("1", problem.Code);
        var response = new Response { Id = "v", Status = ResponseStatus.ValueChanged, Value = "Wasser" };
        Assert.Equal(1d, CodingFactory.Code(response, coding).Score);
    }

    [Fact]
    public void Empty_regex_warning_is_separate_from_syntax_errors()
    {
        var coding = Coding("v", "BASE");
        var rule = new CodingRule { Method = "MATCH_REGEX", Parameters = [" ", ".*", "^Licht$\n^Baum$"] };
        coding.Codes = [new CodeData { Id = 1, RuleSets = [new RuleSet { Rules = [rule] }] }];
        var info = Info("v", "STRING");
        Assert.Empty(CodingSchemeFactory.Validate([info], [coding]));
        rule.Parameters.AddRange(["", "["]);
        var problems = CodingSchemeFactory.Validate([info], [coding]);
        Assert.Contains(problems, p => p.Type == "RULE_PARAMETER_INVALID" && !p.Breaking);
        Assert.Contains(problems, p => p.Type == "RULE_REGEX_INVALID" && p.Breaking);
    }

    [Fact]
    public void Validation_handles_fractional_fragments_unknown_rules_and_uncoded_copy_shapes()
    {
        const string json = """
            {
              "id": "x",
              "sourceType": "BASE",
              "fragmenting": "(.*)",
              "codes": [{
                "id": 1,
                "ruleSets": [{
                  "rules": [{ "method": "MATCH", "parameters": ["x"], "fragment": 0.5 }]
                }]
              }]
            }
            """;
        var fractionalFragment = JsonSerializer.Deserialize<VariableCodingData>(json, IqbJson.Options)!;
        var unknownRule = Coding("unknown", "BASE");
        unknownRule.Codes =
        [
            new CodeData
            {
                Id = 2d,
                RuleSets = [new RuleSet { Rules = [new CodingRule { Method = "FUTURE_RULE", Parameters = ["value"] }] }]
            }
        ];
        var copiedAttachment = Coding("copy", "COPY_VALUE", "attachment");
        copiedAttachment.Codes =
        [
            new CodeData
            {
                Id = 3d,
                RuleSets = [new RuleSet { Rules = [new CodingRule { Method = "NUMERIC_MIN", Parameters = ["1"] }] }]
            }
        ];

        var problems = CodingSchemeFactory.Validate(
            [Info("x", "string"), Info("unknown", "string"), Info("attachment", "attachment")],
            [fractionalFragment, unknownRule, copiedAttachment]);

        Assert.Contains(problems, item => item.VariableId == "x" && item.Type == "RULE_PARAMETER_INVALID");
        Assert.Contains(problems, item => item.VariableId == "unknown" && item.Type == "RULE_PARAMETER_COUNT_MISMATCH");
        Assert.Contains(problems, item => item.VariableId == "copy" && item.Type == "RULE_PARAMETER_INVALID");
    }

    [Fact]
    public void Validation_accepts_supported_array_positions_and_detects_bounds()
    {
        var info = Info("x", "number", multiple: true);
        info.ValuePositionLabels = ["first", "second"];
        var coding = Coding("x", "BASE");
        coding.Fragmenting = "(\\d+)";
        coding.Codes =
        [
            new CodeData
            {
                Id = "INVALID",
                RuleSets =
                [
                    new RuleSet { ValueArrayPos = 3d, Rules = [new CodingRule { Method = "NUMERIC_MATCH", Parameters = ["2"], Fragment = -1 }] },
                    new RuleSet { ValueArrayPos = "SUM", Rules = [new CodingRule { Method = "NUMERIC_MIN", Parameters = ["1"] }] },
                    new RuleSet { ValueArrayPos = "ANY", Rules = [new CodingRule { Method = "IS_TRUE" }] }
                ]
            }
        ];

        var problems = CodingSchemeFactory.Validate([info], [coding]);

        Assert.Contains(problems, item => item.Type == "RULESET_VALUE_ARRAY_POS_INVALID");
        Assert.DoesNotContain(problems, item => item.Type == "RULE_PARAMETER_COUNT_MISMATCH");
    }

    [Fact]
    public void Utility_and_alias_APIs_are_callable()
    {
        var info = Info(" value ", "boolean");
        info.Nullable = true;
        info.Format = "image";
        info.Values = [new VariableValue { Value = true, Label = "yes" }];
        info.ValuePositionLabels = ["one"];
        info.ValuesComplete = true;
        info.Page = "P1";
        var list = new VariableList([info, Info("value", "string"), Info("", "string")]);

        Assert.Single(list.Variables);
        Assert.Equal("value", list.Variables[0].Id);
        var text = CodingFormatter.VarInfoAsText(info);
        Assert.Contains(text, line => line.Contains("Ja/Nein", StringComparison.Ordinal));
        Assert.Contains(text, line => line.Contains("Mögliche Werte", StringComparison.Ordinal));
        Assert.Contains(text, line => line.Contains("geschlossenes Format", StringComparison.Ordinal));
        Assert.Equal(text, CodingTextRenderer.VarInfoAsText(info));

        var coding = CodingFactory.CreateCodingVariable("value");
        coding.SourceParameters!.Processing = ["TAKE_EMPTY_AS_VALID"];
        Assert.Contains("leerer Wert", ToTextFactory.SourceAsText("value", "BASE", [], coding.SourceParameters));
        Assert.Equal("Manuelle Kodierung von Variablen 'a'",
            ToTextFactory.SourceAsText("value", "MANUAL", ["a"], coding.SourceParameters));
        Assert.Contains("unbekannter Wert", ToTextFactory.ProcessingAsText(["UNKNOWN"]));
        Assert.Equal("Unbekannte Quelle", ToTextFactory.SourceAsText("x", "UNKNOWN", []));
        Assert.Empty(CodingSchemeTextRenderer.AsText([]));

        var response = new Response { Id = "value", Status = ResponseStatus.ValueChanged, Value = "x" };
        Assert.Equal(ResponseStatus.NoCoding, CodingEngine.Code(response, coding).Status);
        Assert.Equal(ResponseStatus.NoCoding, ResponseCoder.Code(response, coding).Status);
        Assert.Equal("1", CodingFormatter.CodeAsText(new CodeData { Id = 1d }).Id);
        Assert.Equal("1", CodingTextRenderer.CodeAsText(new CodeData { Id = 1d }).Id);
    }

    [Fact]
    public void Alias_types_forward_the_complete_factory_APIs()
    {
        var info = Info("x", "string");
        var coding = CodingEngine.CreateBaseCodingVariable("x", "BASE");
        coding.Codes = [new CodeData { Id = 1d, RuleSets = [new RuleSet { Rules = [new CodingRule { Method = "MATCH", Parameters = ["x"] }] }] }];
        var response = new Response { Id = "x", Status = ResponseStatus.ValueChanged, Value = "x" };

        Assert.Equal("x", CodingEngine.CreateCodingVariable("x").Id);
        Assert.Equal(1d, CodingEngine.GetValueAsNumber("1"));
        Assert.Equal("1", CodingEngine.GetValueAsString(1d));
        Assert.True(CodingEngine.IsEmptyValue(""));
        Assert.Equal(ResponseStatus.CodingComplete, CodingEngine.Code(response, coding).Status);

        Assert.Equal("x", ResponseCoder.CreateBaseCodingVariable("x", "BASE").Id);
        Assert.Equal("x", ResponseCoder.CreateCodingVariable("x").Id);
        Assert.Equal(1d, ResponseCoder.GetValueAsNumber("1"));
        Assert.Equal("1", ResponseCoder.GetValueAsString(1d));
        Assert.True(ResponseCoder.IsEmptyValue(""));
        Assert.Equal(ResponseStatus.CodingComplete, ResponseCoder.Code(response, coding).Status);

        Assert.Single(CodingSchemeEngine.GetVariableDependencyTree([coding]));
        Assert.Equal("derived", CodingSchemeEngine.DeriveValue([], Coding("derived", "CONCAT_CODE", "x"), []).Id);
        Assert.Single(CodingSchemeEngine.Code([response], [coding]));
        Assert.Empty(CodingSchemeEngine.Validate([info], [coding]));
        Assert.Equal(["x"], CodingSchemeEngine.GetBaseVarsList(["x"], [coding]));

        Assert.Single(SchemeCoder.GetVariableDependencyTree([coding]));
        Assert.Equal("derived", SchemeCoder.DeriveValue([], Coding("derived", "CONCAT_CODE", "x"), []).Id);
        Assert.Single(SchemeCoder.Code([response], [coding]));
        Assert.Empty(SchemeCoder.Validate([info], [coding]));
        Assert.Equal(["x"], SchemeCoder.GetBaseVarsList(["x"], [coding]));

        Assert.NotEmpty(CodingFormatter.SourceAsText("x", "BASE", []));
        Assert.NotEmpty(CodingFormatter.ProcessingAsText(["IGNORE_CASE"]));
        Assert.Equal("1", CodingFormatter.CodeAsText(new CodeData { Id = 1d }).Id);
        Assert.NotEmpty(CodingFormatter.VarInfoAsText(info));
        Assert.NotEmpty(CodingTextRenderer.SourceAsText("x", "BASE", []));
        Assert.NotEmpty(CodingTextRenderer.ProcessingAsText(["IGNORE_CASE"]));
        Assert.Equal("1", CodingTextRenderer.CodeAsText(new CodeData { Id = 1d }).Id);
        Assert.NotEmpty(CodingTextRenderer.VarInfoAsText(info));
    }

    [Fact]
    public void Base_variable_dependencies_are_resolved_recursively_and_uniquely()
    {
        var a = Coding("a", "BASE");
        a.Alias = "A";
        var b = Coding("b", "BASE");
        b.Alias = "B";
        var middle = Coding("middle", "SUM_CODE", "a", "b");
        middle.Alias = "M";
        var target = Coding("target", "SUM_SCORE", "middle", "a");
        target.Alias = "T";

        Assert.Equal(["A", "B"], CodingSchemeFactory.GetBaseVarsList(["T", "missing"], [a, b, middle, target]));
    }

    [Fact]
    public void Coding_reports_invalid_fragment_regex_and_handles_symbolic_codes()
    {
        var response = new Response { Id = "x", Status = ResponseStatus.ValueChanged, Value = "x" };
        var coding = Coding("x", "BASE");
        coding.Fragmenting = "[";
        coding.Codes = [new CodeData { Id = 1d, RuleSets = [] }];
        Exception? reported = null;
        Assert.Equal(ResponseStatus.CodingError, CodingFactory.Code(response, coding, error => reported = error).Status);
        Assert.NotNull(reported);
        Assert.Equal(ResponseStatus.NoCoding, CodingFactory.Code(response, null).Status);

        coding.Fragmenting = string.Empty;
        coding.Codes = [new CodeData { Id = ResponseStatus.Invalid, RuleSets = [new RuleSet { Rules = [new CodingRule { Method = "MATCH", Parameters = ["x"] }] }] }];
        Assert.Equal(ResponseStatus.Invalid, CodingFactory.Code(response, coding).Status);
        coding.Codes = [new CodeData { Id = ResponseStatus.IntendedIncomplete, Type = "INTENDED_INCOMPLETE", Score = 2 }];
        Assert.Equal(ResponseStatus.IntendedIncomplete, CodingFactory.Code(response, coding).Status);
    }

    [Theory]
    [InlineData("\\p{L}+", "p{L}")]
    [InlineData("^[äöü]+$", "äöü")]
    [InlineData("^(?=abc$)abc$", "abc")]
    [InlineData("(?<=a)b", "ab")]
    [InlineData("^(ab)\\1$", "abab")]
    [InlineData("^\\u00e4$", "ä")]
    [InlineData("^\\x61$", "a")]
    public void Coding_and_validation_report_unsupported_preview_regex(string pattern, string value)
    {
        var response = new Response { Id = "x", Status = ResponseStatus.ValueChanged, Value = value };
        var coding = Coding("x", "BASE");
        coding.Codes =
        [
            new CodeData
            {
                Id = 1d,
                RuleSets =
                [
                    new RuleSet
                    {
                        Rules = [new CodingRule { Method = "MATCH_REGEX", Parameters = [pattern] }]
                    }
                ]
            }
        ];
        Exception? reported = null;

        var result = CodingFactory.Code(response, coding, error => reported = error);
        var problems = CodingSchemeFactory.Validate([Info("x", "string")], [coding]);

        Assert.Equal(ResponseStatus.CodingError, result.Status);
        Assert.IsType<NotSupportedException>(reported);
        Assert.Contains(problems, problem => problem.Type == "RULE_REGEX_UNSUPPORTED" && problem.Breaking);
        Assert.DoesNotContain(problems, problem => problem.Type == "RULE_REGEX_INVALID");
    }

    [Fact]
    public void Intended_incomplete_residual_preserves_the_reference_string_code()
    {
        var coding = Coding("x", "BASE");
        coding.Codes =
        [
            new CodeData
            {
                Id = ResponseStatus.IntendedIncomplete,
                Type = ResponseStatus.IntendedIncomplete,
                RuleSets = []
            }
        ];
        var result = CodingFactory.Code(
            new Response { Id = "x", Status = ResponseStatus.ValueChanged, Value = "unmatched" },
            coding);

        Assert.Equal(ResponseStatus.IntendedIncomplete, result.Status);
        Assert.Equal(ResponseStatus.IntendedIncomplete, result.Code);
        var json = JsonSerializer.Serialize(result, IqbJson.Options);
        Assert.Equal(json, JsonSerializer.Serialize(JsonSerializer.Deserialize<Response>(json, IqbJson.Options), IqbJson.Options));
    }

    [Fact]
    public void Complete_coding_is_non_mutating_and_safe_for_parallel_calls()
    {
        var coding = Coding("x", "BASE");
        coding.Codes = [new CodeData { Id = 1d, RuleSets = [new RuleSet { Rules = [new CodingRule { Method = "MATCH", Parameters = ["x"] }] }] }];
        var responses = new List<Response> { new() { Id = "x", Status = ResponseStatus.ValueChanged, Value = "x" } };
        var before = JsonSerializer.Serialize(responses, IqbJson.Options);

        Parallel.For(0, 100, _ =>
        {
            var result = CodingSchemeFactory.Code(responses, [coding]);
            Assert.Equal(ResponseStatus.CodingComplete, result.Single().Status);
        });

        Assert.Equal(before, JsonSerializer.Serialize(responses, IqbJson.Options));
    }

    [Fact]
    public void Simple_text_mode_joins_rules_and_describes_invalid_rules()
    {
        var code = new CodeData
        {
            Id = 1d,
            RuleSets =
            [
                new RuleSet
                {
                    RuleOperatorAnd = true,
                    Rules =
                    [
                        new CodingRule { Method = "MATCH", Parameters = ["a\r\nb"] },
                        new CodingRule { Method = "NUMERIC_MIN", Parameters = [] },
                        new CodingRule { Method = "UNKNOWN" }
                    ]
                }
            ]
        };
        var text = ToTextFactory.CodeAsText(code, "SIMPLE").RuleSetDescriptions.Single();
        Assert.Contains("UND", text);
        Assert.Contains("FALSCHE PARAMETERZAHL", text);
        Assert.Contains("unbekannte Regel", text);
        Assert.Equal("null", ToTextFactory.CodeAsText(new CodeData { Id = null! }).Id);
    }

    [Fact]
    public void Json_union_values_round_trip_and_culture_does_not_change_numbers()
    {
        var response = new Response { Id = "x", Status = ResponseStatus.ValueChanged, Value = new List<object?> { null, "1", 2d, true } };
        var json = JsonSerializer.Serialize(response, IqbJson.Options);
        var copy = JsonSerializer.Deserialize<Response>(json, IqbJson.Options)!;
        Assert.Equal(json, JsonSerializer.Serialize(copy, IqbJson.Options));

        var previous = CultureInfo.CurrentCulture;
        try
        {
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo("de-DE");
            Assert.Equal(1.5d, CodingFactory.GetValueAsNumber("1,5"));
            Assert.Equal("1.5", CodingFactory.GetValueAsString(1.5d));
        }
        finally
        {
            CultureInfo.CurrentCulture = previous;
        }
    }

    [Fact]
    public void Dependency_cycles_are_reported_through_callback()
    {
        var first = Coding("a", "SUM_CODE", "b", "b2");
        var second = Coding("b", "SUM_CODE", "a", "a2");
        Exception? reported = null;

        var result = CodingSchemeEngine.Code([], [first, second], error => reported = error);

        Assert.NotNull(reported);
        Assert.All(result, response => Assert.Equal(ResponseStatus.DeriveError, response.Status));
        Assert.Equal(
            JsonSerializer.Serialize(result, IqbJson.Options),
            JsonSerializer.Serialize(SchemeCoder.Code([], [first, second]), IqbJson.Options));
    }

    [Theory]
    [InlineData("2 + 3 * 4", 14d)]
    [InlineData("2 ^ 3", 8d)]
    [InlineData("-2 + 5", 3d)]
    [InlineData("2 > 1 ? 7 : 9", 7d)]
    [InlineData("false ? 7 : null", null)]
    [InlineData("sqrt(4)", 2d)]
    [InlineData("abs(-2)", 2d)]
    [InlineData("cbrt(-8)", -2d)]
    [InlineData("ceil(1.2)", 2d)]
    [InlineData("floor(1.8)", 1d)]
    [InlineData("fix(-1.8)", -1d)]
    [InlineData("round(1.005, 2)", 1.01d)]
    [InlineData("sign(-3)", -1d)]
    [InlineData("min(3, 1, 2)", 1d)]
    [InlineData("max(3, 1, 2)", 3d)]
    [InlineData("gcd(24, 18, 30)", 6d)]
    [InlineData("gcd(-8, 4)", 4d)]
    [InlineData("gcd(0, 0)", 0d)]
    [InlineData("gcd(0, 5)", 5d)]
    [InlineData("pow(2, 3)", 8d)]
    [InlineData("-5 % 3", 1d)]
    [InlineData("mod(-5, 3)", 1d)]
    [InlineData("exp(0)", 1d)]
    [InlineData("log(e)", 1d)]
    [InlineData("log10(100)", 2d)]
    [InlineData("log2(8)", 3d)]
    [InlineData("sin(0) + cos(0) + tan(0)", 1d)]
    [InlineData("asin(0) + acos(1) + atan(0) + atan2(0, 1)", 0d)]
    [InlineData("hypot(3, 4)", 5d)]
    [InlineData("square(3)", 9d)]
    [InlineData("cube(3)", 27d)]
    [InlineData("nthRoot(27, 3)", 3d)]
    [InlineData("pi > 3 ? 1 : 0", 1d)]
    [InlineData("tau > 6 ? 1 : 0", 1d)]
    [InlineData("phi > 1 ? 1 : 0", 1d)]
    public void Solver_supports_documented_expressions(string expression, double? expected)
    {
        var coding = Coding("d", "SOLVER", "a", "b");
        coding.SourceParameters!.SolverExpression = expression;
        var result = CodingSchemeFactory.DeriveValue([], coding, []);
        if (expected is null)
        {
            Assert.Null(result.Value);
        }
        else
        {
            Assert.Equal(expected, result.Value);
        }
    }

    [Theory]
    [InlineData("gcd(8)")]
    [InlineData("gcd(2.5, 1.5)")]
    [InlineData("gcd(Infinity, 2)")]
    [InlineData("sqrt()")]
    [InlineData("round(1, 16)")]
    [InlineData("min()")]
    [InlineData("nthRoot(4, 0)")]
    [InlineData("sqrt(-1)")]
    [InlineData("Infinity")]
    [InlineData("[1, 2]")]
    public void Solver_rejects_unsupported_or_non_finite_results(string expression)
    {
        var coding = Coding("d", "SOLVER");
        coding.SourceParameters!.SolverExpression = expression;

        var result = CodingSchemeFactory.DeriveValue([], coding, []);

        Assert.Equal(ResponseStatus.DeriveError, result.Status);
        Assert.Null(result.Value);
    }

    [Fact]
    public void Invalid_fractional_fragment_does_not_match_a_regex()
    {
        var coding = Coding("x", "BASE");
        coding.Fragmenting = "(.)";
        coding.Codes =
        [
            new CodeData
            {
                Id = 7d,
                Type = "UNSET",
                RuleSets =
                [
                    new RuleSet
                    {
                        Rules =
                        [
                            new CodingRule
                            {
                                Method = "MATCH_REGEX",
                                Parameters = ["^[A-Za-z]*$"],
                                Fragment = 0.5d
                            }
                        ]
                    }
                ]
            }
        ];

        var result = CodingFactory.Code(new Response { Id = "x", Status = "VALUE_CHANGED", Value = "0" }, coding);

        Assert.Null(result.Code);
        Assert.Equal(ResponseStatus.CodingError, result.Status);
    }

    [Fact]
    public void Invalid_fractional_fragment_does_not_match_a_numeric_rule()
    {
        var coding = Coding("x", "BASE");
        coding.Fragmenting = "(.)";
        coding.Codes =
        [
            new CodeData
            {
                Id = 7d,
                Type = "UNSET",
                RuleSets =
                [
                    new RuleSet
                    {
                        Rules =
                        [
                            new CodingRule
                            {
                                Method = "NUMERIC_MATCH",
                                Parameters = ["0"],
                                Fragment = 0.5d
                            }
                        ]
                    }
                ]
            }
        ];
        Exception? reported = null;

        var result = CodingFactory.Code(
            new Response { Id = "x", Status = "VALUE_CHANGED", Value = "0" },
            coding,
            error => reported = error);

        Assert.IsType<InvalidOperationException>(reported);
        Assert.Null(result.Code);
        Assert.Equal(ResponseStatus.CodingError, result.Status);
    }

    private static VariableCodingData Coding(string id, string sourceType, params string[] sources) => new()
    {
        Id = id,
        Alias = id,
        SourceType = sourceType,
        SourceParameters = new VariableSourceParameters { Processing = [], SolverExpression = string.Empty },
        DeriveSources = [.. sources],
        Processing = [],
        Codes = []
    };

    [Theory]
    [InlineData("CHEM_ELEMENT_SYMBOLS", "string", "Datentyp: String/Text; Format: Chemische Elementsymbole (durch Leerzeichen getrennt)")]
    [InlineData("CHEM_MOLECULE", "json", "Datentyp: Daten im JSON-Format; Format: Molekül mit Bild (JSON)")]
    [InlineData("chem-element-symbols", "string", "Datentyp: String/Text; Format: Chemische Elementsymbole (durch Leerzeichen getrennt)")]
    [InlineData("chem-molecule", "json", "Datentyp: Daten im JSON-Format; Format: Molekül mit Bild (JSON)")]
    public void Chemistry_widget_formats_are_named(string format, string type, string expected)
    {
        var info = Info("value", type);
        info.Format = format;

        Assert.Equal(expected, ToTextFactory.VarInfoAsText(info)[0]);
    }

    [Theory]
    [InlineData("no-value", "NO_VALUE")]
    [InlineData("coded", "CODED")]
    [InlineData("NO_VALUE", "NO_VALUE")]
    [InlineData("", "")]
    [InlineData("ggb-file", "ggb-file")]
    [InlineData("Fancy-Type", "Fancy-Type")]
    public void VariableInfo_type_is_normalized_to_the_2x_spelling(string type, string expected) =>
        Assert.Equal(expected, VariableInfoSpelling.NormalizeType(type));

    [Theory]
    [InlineData("ggb-file", "GGB_FILE")]
    [InlineData("math-text-mix", "MATH_TEXT_MIX")]
    [InlineData("GGB_FILE", "GGB_FILE")]
    [InlineData("CHEM_MOLECULE", "CHEM_MOLECULE")]
    [InlineData("chem-molecule", "CHEM_MOLECULE")]
    [InlineData("", "")]
    [InlineData("no-value", "no-value")]
    public void VariableInfo_format_is_normalized_to_the_2x_spelling(string format, string expected) =>
        Assert.Equal(expected, VariableInfoSpelling.NormalizeFormat(format));

    [Theory]
    [InlineData("number")]
    [InlineData("NUMBER")]
    public void VariableInfo_floating_point_label_is_spelled_correctly(string type) =>
        Assert.Equal(["Datentyp: Zahl (Fließkomma)"], ToTextFactory.VarInfoAsText(Info("value", type)));

    [Theory]
    [InlineData("string", "STRING", "text-selection", "TEXT_SELECTION")]
    [InlineData("number", "NUMBER", "ggb-file", "GGB_FILE")]
    [InlineData("no-value", "NO_VALUE", "math-table", "MATH_TABLE")]
    public void VariableInfo_text_is_the_same_in_both_spellings(string typeV1, string typeV2, string formatV1, string formatV2)
    {
        var v1 = Info("value", typeV1);
        v1.Format = formatV1;
        var v2 = Info("value", typeV2);
        v2.Format = formatV2;

        var v1Text = ToTextFactory.VarInfoAsText(v1)[0];
        Assert.DoesNotContain("unbekannt", v1Text);
        Assert.Equal(v1Text, ToTextFactory.VarInfoAsText(v2)[0]);
    }

    [Theory]
    [InlineData("string")]
    [InlineData("INTEGER")]
    [InlineData("NO_VALUE")]
    public void Validation_reports_references_to_an_inactive_source_on_the_dependent(string type)
    {
        var info = Info("v", type);
        var inactive = Coding("v", "BASE_NO_VALUE");
        Assert.Empty(CodingSchemeFactory.Validate([info], [inactive]));
        Assert.Contains(CodingSchemeFactory.Validate([], [inactive]),
            p => p.Type == "SOURCE_MISSING" && p.VariableId == "v" && p.Breaking);
        var copy = Coding("copy", "COPY_VALUE", "v");
        var problem = Assert.Single(CodingSchemeFactory.Validate([info], [inactive, copy]), p => p.Breaking);
        Assert.Equal("INVALID_SOURCE", problem.Type);
        Assert.Equal("copy", problem.VariableId);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void Validation_accepts_only_the_legacy_negative_position(bool multiple)
    {
        var coding = Coding("v", "BASE");
        var rule = new CodingRule { Method = "MATCH", Parameters = ["A"] };
        var set = new RuleSet { ValueArrayPos = -1, Rules = [rule] };
        coding.Codes = [new CodeData { Id = 1, RuleSets = [set] }];
        var info = Info("v", "STRING", multiple);
        Assert.Empty(CodingSchemeFactory.Validate([info], [coding]));
        Assert.Equal(-1d, set.ValueArrayPos);
        set.ValueArrayPos = -2;
        Assert.Contains(CodingSchemeFactory.Validate([info], [coding]),
            p => p.Type == "RULESET_VALUE_ARRAY_POS_INVALID" && p.Breaking);
        set.ValueArrayPos = -1;
        rule.Parameters = [];
        Assert.Contains(CodingSchemeFactory.Validate([info], [coding]), p => p.Type == "RULE_PARAMETER_COUNT_MISMATCH");
    }

    [Fact]
    public void Validation_reads_the_2x_spelling_of_base_variable_types()
    {
        var number = Coding("number", "BASE");
        number.Codes = [new CodeData { Id = 1d, RuleSets = [new RuleSet { Rules = [new CodingRule { Method = "NUMERIC_MATCH", Parameters = ["1"] }] }] }];
        var noValue = Coding("no-value", "BASE_NO_VALUE");

        var problems = CodingSchemeFactory.Validate(
            [Info("number", "NUMBER"), Info("no-value", "NO_VALUE")],
            [number, noValue]);

        Assert.DoesNotContain(problems, item => item.Type is "RULE_PARAMETER_INVALID" or "INVALID_SOURCE");
    }

    private static VariableInfo Info(string id, string type, bool multiple = false) => new()
    {
        Id = id,
        Type = type,
        Format = string.Empty,
        Multiple = multiple,
        Values = [],
        ValuePositionLabels = []
    };
}
