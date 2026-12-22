-- Benchmark: 2M-iteration integer loop in one process.
entity loop_tb is
end entity;

architecture sim of loop_tb is
begin
  process
    variable acc : integer := 0;
  begin
    for i in 1 to 2_000_000 loop
      acc := (acc + i * 7) mod 1_000_003;
    end loop;
    report "loop_tb done, acc = " & integer'image(acc);
    wait;
  end process;
end architecture;
