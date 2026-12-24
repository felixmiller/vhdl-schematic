// Testbench: reset, then count with enable; max at 15, hold without enable
`timescale 1ns / 1ps
module counter_tb;
  reg        clk = 0, rst = 0, en = 0;
  wire [3:0] q;
  wire       max;
  integer    i;

  counter dut (.clk(clk), .rst(rst), .en(en), .q(q), .max(max));

  always #5 clk = ~clk;

  initial begin
    rst = 1;
    @(posedge clk);
    rst <= 0;
    en  <= 1;
    for (i = 1; i <= 15; i = i + 1)
      @(posedge clk);
    #1;
    if (q !== 4'd15 || max !== 1'b1) $error("counter should be at 15");
    en = 0;
    #30;
    if (q !== 4'd15) $error("counter should hold without enable");
    en = 1;
    #50;
    $info("done, q = %b", q);
    $finish;
  end
endmodule
