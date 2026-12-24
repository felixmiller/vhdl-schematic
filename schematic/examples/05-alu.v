// 4-bit ALU
// add, subtract, and, or; with zero flag
module alu (
  input  wire [3:0] a, b,
  input  wire [1:0] op,
  output reg  [3:0] y,
  output wire       zero
);
  always @(*)
    case (op)
      2'b00:   y = a + b;
      2'b01:   y = a - b;
      2'b10:   y = a & b;
      default: y = a | b;
    endcase

  assign zero = (y == 4'd0);
endmodule
