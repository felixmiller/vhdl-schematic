// Testbench: din = 1 1 0 1 0 1 1 0 1 0 0; found after each 1-0-1
`timescale 1ns / 1ps
module seq_detector_tb;
  reg  clk = 0, rst = 0, din = 0;
  wire found;
  localparam [0:10] INPUTS = 11'b11010110100;
  integer i, count;

  seq_detector dut (.clk(clk), .rst(rst), .din(din), .found(found));

  always #5 clk = ~clk;

  initial begin
    count = 0;
    rst = 1;
    @(posedge clk);
    rst <= 0;
    for (i = 0; i <= 10; i = i + 1) begin
      din <= INPUTS[i];
      @(posedge clk);
      #1;
      if (found) count = count + 1;
    end
    if (count != 3) $error("expected 3 detections, got %0d", count);
    $info("done, %0d detections", count);
    $finish;
  end
endmodule
