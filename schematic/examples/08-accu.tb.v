// Testbench: add a (sel = 1) and b (sel = 0) into the accumulator
`timescale 1ns / 1ps
module accu_tb;
  reg        clk = 0, rst = 0, en = 0, sel = 0;
  reg  [3:0] a, b;
  wire [3:0] sum;
  wire       big, par, flag;
  integer    i;

  accu dut (.clk(clk), .rst(rst), .en(en), .sel(sel), .a(a), .b(b),
            .sum(sum), .big(big), .par(par), .flag(flag));

  always #5 clk = ~clk;

  initial begin
    a = 4'd3;
    b = 4'd1;
    rst = 1;
    @(posedge clk);
    rst <= 0;
    en  <= 1;
    sel <= 1;
    for (i = 1; i <= 3; i = i + 1)  // 3 + 3 + 3 = 9
      @(posedge clk);
    sel <= 0;
    @(posedge clk);                 // + 1 = 10
    en <= 0;
    #1;
    if (sum !== 4'd10 || big !== 1'b1) $error("sum should be 10");
    #20;
    $info("done, sum = %0d", sum);
    $finish;
  end
endmodule
