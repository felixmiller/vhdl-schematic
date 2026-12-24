// 4-bit counter
// synchronous reset and enable, max = 1 at the highest count
module counter (
  input  wire       clk, rst, en,
  output reg  [3:0] q,
  output wire       max
);
  always @(posedge clk)
    if (rst)
      q <= 4'd0;
    else if (en)
      q <= q + 4'd1;

  assign max = (q == 4'd15);
endmodule
