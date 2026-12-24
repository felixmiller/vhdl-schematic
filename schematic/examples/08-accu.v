// Accumulator
// adder, multiplexer, comparator, gates and a submodule:
// every kind of element the schematic draws
module parity (
  input  wire [3:0] d,
  output wire       p
);
  assign p = ^d;
endmodule

module accu (
  input  wire       clk, rst, en, sel,
  input  wire [3:0] a, b,
  output wire [3:0] sum,
  output wire       big, par, flag
);
  reg  [3:0] acc;
  wire [3:0] operand = sel ? a : b;

  always @(posedge clk)
    if (rst)
      acc <= 4'd0;
    else if (en)
      acc <= acc + operand;

  assign sum  = acc;
  assign big  = (acc > 4'd9);
  assign flag = (a[0] & b[0]) | ~sel;

  parity u_par (.d(acc), .p(par));
endmodule
