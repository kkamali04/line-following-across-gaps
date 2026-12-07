// Exact ABI-v1 scorer: registered squares, accumulators, then final comparison.
module lf_score_core (
    input wire clk, input wire reset, input wire start,
    input wire [31:0] input_id,
    input wire [31:0] effort0, effort1, effort2,
    input wire sample_valid, output wire sample_ready,
    input wire signed [15:0] lateral0, lateral1, lateral2,
    output reg done, output reg busy,
    output reg [31:0] result_id,
    output reg [63:0] score0, score1, score2,
    output reg [1:0] winner
);
    reg [5:0] sample_index;
    reg [31:0] active_id;
    reg collecting, product_valid, product_last, finishing;
    reg [31:0] product0, product1, product2;
    reg [63:0] accumulator0, accumulator1, accumulator2;
    wire signed [31:0] square0 = lateral0 * lateral0;
    wire signed [31:0] square1 = lateral1 * lateral1;
    wire signed [31:0] square2 = lateral2 * lateral2;
    wire [63:0] next0 = accumulator0 + {32'b0, product0};
    wire [63:0] next1 = accumulator1 + {32'b0, product1};
    wire [63:0] next2 = accumulator2 + {32'b0, product2};
    assign sample_ready = busy && collecting && !reset;
    always @(posedge clk) begin
        if (reset) begin
            done <= 0; busy <= 0; sample_index <= 0; active_id <= 0;
            collecting <= 0; product_valid <= 0; product_last <= 0; finishing <= 0;
            product0 <= 0; product1 <= 0; product2 <= 0;
            accumulator0 <= 0; accumulator1 <= 0; accumulator2 <= 0;
            result_id <= 0; score0 <= 0; score1 <= 0; score2 <= 0; winner <= 0;
        end else begin
            done <= 0;
            if (!busy && start) begin
                active_id <= input_id;
                accumulator0 <= {32'b0, effort0};
                accumulator1 <= {32'b0, effort1};
                accumulator2 <= {32'b0, effort2};
                sample_index <= 0; busy <= 1; collecting <= 1;
                product_valid <= 0; finishing <= 0;
            end else begin
                // Stage 1: register squares only for an accepted sample triple.
                product_valid <= sample_valid && sample_ready;
                if (sample_valid && sample_ready) begin
                    product0 <= square0; product1 <= square1; product2 <= square2;
                    product_last <= (sample_index == 63);
                    if (sample_index == 63) collecting <= 0;
                    else sample_index <= sample_index + 1'b1;
                end
                // Stage 2: add the preceding valid products, including across bubbles.
                if (product_valid) begin
                    accumulator0 <= next0; accumulator1 <= next1; accumulator2 <= next2;
                    if (product_last) finishing <= 1;
                end
                // Stage 3: compare registered final sums, two clocks after sample 64.
                if (finishing) begin
                    result_id <= active_id;
                    score0 <= accumulator0; score1 <= accumulator1; score2 <= accumulator2;
                    // <= comparisons preserve the lowest index on ties.
                    if (accumulator0 <= accumulator1 && accumulator0 <= accumulator2) winner <= 0;
                    else if (accumulator1 <= accumulator2) winner <= 1;
                    else winner <= 2;
                    busy <= 0; done <= 1; finishing <= 0;
                end
            end
        end
    end
endmodule
