-- Testbench: din = 1 1 0 1 0 1 1 0 1 0 0; found after each 1-0-1
library ieee;
use ieee.std_logic_1164.all;

entity seq_detector_tb is
end entity;

architecture sim of seq_detector_tb is
  signal clk, rst, din, found : std_logic := '0';
  constant inputs : std_logic_vector(0 to 10) := "11010110100";
begin
  dut : entity work.seq_detector port map (clk => clk, rst => rst, din => din, found => found);

  clk <= not clk after 5 ns;

  process
    variable count : natural := 0;
  begin
    rst <= '1';
    wait until rising_edge(clk);
    rst <= '0';
    for i in inputs'range loop
      din <= inputs(i);
      wait until rising_edge(clk);
      wait for 1 ns;
      if found = '1' then
        count := count + 1;
      end if;
    end loop;
    assert count = 3 report "expected 3 detections, got " & integer'image(count) severity error;
    report "done, " & integer'image(count) & " detections";
    std.env.finish;
  end process;
end architecture;
