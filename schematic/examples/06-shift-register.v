// 8-bit shift register
// serial in, parallel out, asynchronous reset
module shift_register (
  input  wire       clk, rst, en, din,
  output reg  [7:0] q
);
  always @(posedge clk or posedge rst)
    if (rst)
      q <= 8'd0;
    else if (en)
      q <= {q[6:0], din};
endmodule
