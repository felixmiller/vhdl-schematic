// Testbench: asynchronous reset, then shift in 1-0-1-1-0-0-1-1
`timescale 1ns / 1ps
module shift_register_tb;
  reg        clk = 0, rst = 0, en = 0, din = 0;
  wire [7:0] q;
  localparam [7:0] PATTERN = 8'b10110011;
  integer    i;

  shift_register dut (.clk(clk), .rst(rst), .en(en), .din(din), .q(q));

  always #5 clk = ~clk;

  initial begin
    rst = 1;
    #12;
    rst = 0;
    en  = 1;
    for (i = 7; i >= 0; i = i - 1) begin
      din = PATTERN[i];
      @(posedge clk);
      #1;
    end
    en = 0;
    if (q !== PATTERN) $error("q should be %b", PATTERN);
    #20;
    rst = 1;  // asynchronous: clears q at once
    #1;
    if (q !== 8'd0) $error("reset should clear q");
    $info("done");
    $finish;
  end
endmodule
