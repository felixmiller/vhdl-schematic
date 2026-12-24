// Testbench: every select value with a few data patterns
`timescale 1ns / 1ps
module mux4_tb;
  reg  [3:0] d;
  reg  [1:0] sel;
  wire       y;
  reg  [3:0] patterns [0:5];
  integer    p, s;

  mux4 dut (.d(d), .sel(sel), .y(y));

  initial begin
    patterns[0] = 4'b0001; patterns[1] = 4'b0010; patterns[2] = 4'b0100;
    patterns[3] = 4'b1000; patterns[4] = 4'b1010; patterns[5] = 4'b0110;
    for (p = 0; p < 6; p = p + 1) begin
      d = patterns[p];
      for (s = 0; s < 4; s = s + 1) begin
        sel = s;
        #10;
        if (y !== d[s]) $error("wrong input selected");
      end
    end
    $info("done");
    $finish;
  end
endmodule
